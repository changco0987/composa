using System.Security.Claims;
using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Modules.Identity.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Modules.Identity;

public sealed record AdminUserRow(Guid Id, string Email, string DisplayName, long? AvatarVersion, DateTime CreatedAt, DateTime? LastSeenAt,
    bool IsAdmin, bool ServerAdmin, DateTime? SuspendedAt, bool TwoFactorEnabled, bool HasPassword, bool GoogleConnected, bool EmailVerified, int OwnedDesignSystems);
public sealed record AdminUserPage(AdminUserRow[] Items, int Total, int Page, int PageSize);
public sealed record AdminSession(Guid Id, DateTime CreatedAt, DateTime LastSeenAt);
public sealed record AdminApiKey(Guid Id, string Name, string Last4, ApiKeyScope Scope, DateTime CreatedAt, DateTime ExpiresAt, DateTime? LastUsedAt);
public sealed record AdminUserDetail(AdminUserRow User, string? SuspendedReason, int Passkeys, DateTime? LockoutEnd,
    UserDesignSystem[] DesignSystems, AdminSession[] Sessions, AdminApiKey[] ApiKeys);
/// <summary>One line of a user's history: an account event (Kind "account") or a design-system change (Kind "design-system").</summary>
public sealed record AdminActivity(DateTime At, string Kind, string Type, string Detail, string? Network, string? ActorName, Guid? DesignSystemId, string? DesignSystemName);
public sealed record AdminActivityPage(AdminActivity[] Items, int Total, int Page, int PageSize);
public sealed record AdminLogEntry(DateTime At, Guid ActorId, string ActorName, Guid UserId, string? UserName, string Type, string Detail);
public sealed record AdminLogPage(AdminLogEntry[] Items, int Total, int Page, int PageSize);
public sealed record AdminActionRequest(string Reason);
public sealed record AdminRoleRequest(bool IsAdmin, string Reason);
public sealed record AdminHandOverRequest(Guid FromUserId, Guid ToUserId, string Reason);

/// <summary>
/// The backoffice: admins see every account and act on them. Browser sign-in only (never an API key), the admin needs
/// two-factor or a passkey, every action takes a reason and is logged for good, and admins can't act on themselves or
/// on other admins (except granting or removing admin).
/// </summary>
public static partial class IdentityModule
{
    /// <summary>How deep paging goes (page x size): the activity merge reads this many rows from each source at most.</summary>
    private const int MaxDepth = 10_000;

    /// <summary>Page size (1-100, default 20) and page number (1 up to <see cref="MaxDepth"/> rows deep).</summary>
    private static (int Page, int Size) Paging(int? page, int? pageSize)
    {
        var size = Math.Clamp(pageSize ?? 20, 1, 100);
        return (Math.Clamp(page ?? 1, 1, MaxDepth / size), size);
    }

    private static void MapAdminEndpoints(this RouteGroupBuilder api)
    {
        var g = api.MapGroup("/admin").WithTags("Admin")
            .RequireAuthorization(p => p.AddAuthenticationSchemes(CookieAuthenticationDefaults.AuthenticationScheme).RequireAuthenticatedUser())
            .AddEndpointFilter(AdminOnly).ProducesProblem(403);
        g.MapGet("/users", ListUsers);
        g.MapGet("/users/{userId:guid}", GetUser).ProducesProblem(404);
        g.MapGet("/users/{userId:guid}/activity", UserActivity);
        g.MapGet("/log", AdminLog);
        g.MapPost("/users/{userId:guid}/suspend", Suspend).ProducesProblem(400).ProducesProblem(404);
        g.MapPost("/users/{userId:guid}/reactivate", Reactivate).ProducesProblem(400).ProducesProblem(404);
        g.MapPost("/users/{userId:guid}/sign-out", EndSessions).ProducesProblem(400).ProducesProblem(404);
        g.MapPost("/users/{userId:guid}/revoke-keys", RevokeKeys).ProducesProblem(400).ProducesProblem(404);
        g.MapPost("/users/{userId:guid}/reset-security", ResetSecurity).ProducesProblem(400).ProducesProblem(404);
        g.MapPost("/users/{userId:guid}/delete", AdminDeleteUser).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        g.MapPut("/users/{userId:guid}/admin", SetAdmin).ProducesProblem(400).ProducesProblem(404);
        g.MapPost("/design-systems/{designSystemId:guid}/hand-over", HandOver).ProducesProblem(400).ProducesProblem(404);
    }

    private static Guid AdminId(HttpContext ctx) => Guid.Parse(ctx.User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static async ValueTask<object?> AdminOnly(EndpointFilterInvocationContext f, EndpointFilterDelegate next)
    {
        var ctx = f.HttpContext;
        var db = ctx.RequestServices.GetRequiredService<AppDbContext>();
        var id = AdminId(ctx);
        var u = await db.Set<User>().AsNoTracking().SingleOrDefaultAsync(x => x.Id == id);
        if (u is null || !IsAdmin(u)) return Problems.Forbidden("The backoffice is for admins only.");
        // A stolen password alone must not reach everyone's accounts.
        if (!u.TwoFactorEnabled && !await db.Set<Passkey>().AnyAsync(p => p.UserId == id))
            return Problems.Forbidden("Turn on two-factor authentication or add a passkey in Account settings to use the backoffice.");
        if (!ctx.User.HasClaim(StrongClaim, "1"))
            return Problems.Forbidden("Sign out and sign in again with your two-factor code or a passkey to use the backoffice.");
        return await next(f);
    }

    private static IQueryable<AdminUserRow> Rows(AppDbContext db, IQueryable<User> users)
    {
        var env = AdminEmails.ToList();
        return users.Select(u => new AdminUserRow(u.Id, u.Email, u.DisplayName, u.AvatarVersion, u.CreatedAt,
            db.Set<UserSession>().Where(s => s.UserId == u.Id).Max(s => (DateTime?)s.LastSeenAt),
            u.IsAdmin || (u.EmailVerified && env.Contains(u.Email)), u.EmailVerified && env.Contains(u.Email), u.SuspendedAt, u.TwoFactorEnabled, u.PasswordHash != "", u.GoogleId != null, u.EmailVerified, 0));
    }

    private static async Task<Ok<AdminUserPage>> ListUsers(string? query, string? status, int? page, int? pageSize, AppDbContext db, IUserMemberships memberships)
    {
        var users = db.Set<User>().AsNoTracking();
        var q = (query ?? "").Trim().ToLowerInvariant();
        if (q.Length > 0)
        {
            var like = "%" + q.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
            users = users.Where(u => EF.Functions.Like(u.Email, like) || EF.Functions.Like(u.DisplayName, like));
        }
        var env = AdminEmails.ToList();
        users = status switch
        {
            "suspended" => users.Where(u => u.SuspendedAt != null),
            "active" => users.Where(u => u.SuspendedAt == null),
            "admins" => users.Where(u => u.IsAdmin || (u.EmailVerified && env.Contains(u.Email))),
            _ => users,
        };
        var (p, size) = Paging(page, pageSize);
        var total = await users.CountAsync();
        var rows = await Rows(db, users.OrderByDescending(u => u.CreatedAt).ThenBy(u => u.Id).Skip((p - 1) * size).Take(size)).ToArrayAsync();
        var owned = await memberships.CountOwnedByAsync(rows.Select(r => r.Id).ToArray());
        return TypedResults.Ok(new AdminUserPage([.. rows.Select(r => r with { OwnedDesignSystems = owned.GetValueOrDefault(r.Id) })], total, p, size));
    }

    private static async Task<Results<Ok<AdminUserDetail>, ProblemHttpResult>> GetUser(Guid userId, AppDbContext db, IUserMemberships memberships)
    {
        var u = await db.Set<User>().AsNoTracking().SingleOrDefaultAsync(x => x.Id == userId);
        if (u is null) return Problems.NotFound("User not found");
        var row = await Rows(db, db.Set<User>().AsNoTracking().Where(x => x.Id == userId)).SingleAsync();
        var designSystems = await memberships.ListAsync(userId);
        var sessions = await db.Set<UserSession>().AsNoTracking().Where(s => s.UserId == userId).OrderByDescending(s => s.LastSeenAt)
            .Select(s => new AdminSession(s.Id, s.CreatedAt, s.LastSeenAt)).ToArrayAsync();
        var keys = await db.Set<ApiKey>().AsNoTracking().Where(k => k.UserId == userId && k.ExpiresAt > DateTime.UtcNow).OrderByDescending(k => k.CreatedAt)
            .Select(k => new AdminApiKey(k.Id, k.Name, k.Last4, k.Scope, k.CreatedAt, k.ExpiresAt, k.LastUsedAt)).ToArrayAsync();
        var passkeys = await db.Set<Passkey>().CountAsync(p => p.UserId == userId);
        return TypedResults.Ok(new AdminUserDetail(row with { OwnedDesignSystems = designSystems.Count(d => d.Role == "owner") }, u.SuspendedReason, passkeys,
            u.LockoutEnd > DateTime.UtcNow ? u.LockoutEnd : null, designSystems, sessions, keys));
    }

    /// <summary>Account events and design-system changes, merged newest first, one page at a time.</summary>
    /// <remarks>Two tables, so a page is cut from the newest (page x size) rows of each, merged.</remarks>
    private static async Task<Ok<AdminActivityPage>> UserActivity(Guid userId, int? page, int? pageSize, AppDbContext db, IUserMemberships memberships, IUserDirectory directory)
    {
        var (p, size) = Paging(page, pageSize);
        var depth = p * size;
        var mine = db.Set<AccountEvent>().AsNoTracking().Where(e => e.UserId == userId);
        var total = await mine.CountAsync() + await memberships.CountActivityAsync(userId);
        var events = await mine.OrderByDescending(e => e.At).ThenBy(e => e.Id).Take(depth).ToListAsync();
        var edits = await memberships.ActivityAsync(userId, depth);
        var items = events
            .Select(e => (e.At, Event: e, Edit: (UserDesignSystemActivity?)null))
            .Concat(edits.Select(x => (x.At, Event: (AccountEvent?)null, Edit: (UserDesignSystemActivity?)x)))
            .OrderByDescending(x => x.At).Skip(depth - size).Take(size).ToList();
        var actors = await directory.GetUsersAsync(items.Where(x => x.Event?.ActorId != null).Select(x => x.Event!.ActorId!.Value));
        return TypedResults.Ok(new AdminActivityPage([.. items.Select(x => x.Event is { } e
            ? new AdminActivity(e.At, "account", e.Type, e.Detail, e.Network, e.ActorId is { } a ? actors.GetValueOrDefault(a)?.DisplayName ?? "A former admin" : null, null, null)
            : new AdminActivity(x.At, "design-system", x.Edit!.Action, x.Edit.Summary, null, null, x.Edit.DesignSystemId, x.Edit.DesignSystemName))], total, p, size));
    }

    private static async Task<Ok<AdminLogPage>> AdminLog(int? page, int? pageSize, AppDbContext db, IUserDirectory directory)
    {
        var (p, size) = Paging(page, pageSize);
        var actions = db.Set<AccountEvent>().AsNoTracking().Where(e => e.ActorId != null);
        var total = await actions.CountAsync();
        var rows = await actions.OrderByDescending(e => e.At).ThenBy(e => e.Id).Skip((p - 1) * size).Take(size).ToListAsync();
        var people = await directory.GetUsersAsync(rows.SelectMany(e => new[] { e.UserId, e.ActorId!.Value }));
        return TypedResults.Ok(new AdminLogPage([.. rows.Select(e => new AdminLogEntry(e.At, e.ActorId!.Value, people.GetValueOrDefault(e.ActorId.Value)?.DisplayName ?? "A former admin",
            e.UserId, people.GetValueOrDefault(e.UserId)?.DisplayName, e.Type, e.Detail))], total, p, size));
    }

    // ---- actions ----

    /// <summary>The target, loaded for change, or why the action isn't allowed.</summary>
    private static async Task<(User? Target, ProblemHttpResult? Error, string Reason)> Target(HttpContext ctx, AppDbContext db, Guid userId, string? reason, bool adminsToo = false)
    {
        var r = (reason ?? "").Trim();
        if (r.Length is < 3 or > 500) return (null, Problems.Invalid(["Give a reason (3-500 characters). It's kept in the admin log."]), r);
        var u = await db.Set<User>().SingleOrDefaultAsync(x => x.Id == userId);
        if (u is null) return (null, Problems.NotFound("User not found"), r);
        if (u.Id == AdminId(ctx)) return (null, Problems.BadRequest("You can't do this to your own account here. Use Account settings."), r);
        if (!adminsToo && IsAdmin(u)) return (null, Problems.BadRequest("Admins can't act on other admins. Remove their admin role first."), r);
        return (u, null, r);
    }

    private static Task Log(HttpContext ctx, User target, string type, string detail) => AccountEvents.RecordAsync(ctx, target.Id, type, detail, AdminId(ctx));

    /// <summary>Ends every session at once (the version makes old cookies fail; the rows just tidy up).</summary>
    private static async Task EndAllSessions(AppDbContext db, User u)
    {
        await db.SaveChangesAsync();
        // In SQL, so a sign-out the user does at the same moment can't leave both at one version.
        await db.Set<User>().Where(x => x.Id == u.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.SessionVersion, x => x.SessionVersion + 1));
        await db.Set<UserSession>().Where(s => s.UserId == u.Id).ExecuteDeleteAsync();
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> Suspend(Guid userId, AdminActionRequest req, HttpContext ctx, AppDbContext db)
    {
        var (u, error, reason) = await Target(ctx, db, userId, req.Reason);
        if (error is not null) return error;
        if (u!.SuspendedAt is not null) return Problems.BadRequest("This account is already suspended.");
        u.SuspendedAt = DateTime.UtcNow;
        u.SuspendedReason = reason;
        await EndAllSessions(db, u); // API keys stop working too: their check needs the account active
        await Log(ctx, u, "admin.suspend", reason);
        return TypedResults.NoContent();
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> Reactivate(Guid userId, AdminActionRequest req, HttpContext ctx, AppDbContext db)
    {
        var (u, error, reason) = await Target(ctx, db, userId, req.Reason);
        if (error is not null) return error;
        if (u!.SuspendedAt is null) return Problems.BadRequest("This account isn't suspended.");
        u.SuspendedAt = null;
        u.SuspendedReason = null;
        await db.SaveChangesAsync();
        await Log(ctx, u, "admin.reactivate", reason);
        return TypedResults.NoContent();
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> EndSessions(Guid userId, AdminActionRequest req, HttpContext ctx, AppDbContext db)
    {
        var (u, error, reason) = await Target(ctx, db, userId, req.Reason);
        if (error is not null) return error;
        await EndAllSessions(db, u!);
        await Log(ctx, u!, "admin.sign-out", reason);
        return TypedResults.NoContent();
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> RevokeKeys(Guid userId, AdminActionRequest req, HttpContext ctx, AppDbContext db)
    {
        var (u, error, reason) = await Target(ctx, db, userId, req.Reason);
        if (error is not null) return error;
        var n = await db.Set<ApiKey>().Where(k => k.UserId == userId).ExecuteDeleteAsync();
        await Log(ctx, u!, "admin.revoke-keys", $"{n} key{(n == 1 ? "" : "s")} · {reason}");
        return TypedResults.NoContent();
    }

    /// <summary>For a locked-out user: turns off two-factor, removes passkeys, and clears password lockouts. Their password stays.</summary>
    private static async Task<Results<NoContent, ProblemHttpResult>> ResetSecurity(Guid userId, AdminActionRequest req, HttpContext ctx, AppDbContext db)
    {
        var (u, error, reason) = await Target(ctx, db, userId, req.Reason);
        if (error is not null) return error;
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            u!.TwoFactorEnabled = false; u.TotpSecret = null; u.LastTotpStep = 0;
            ClearFailures(u);
            await db.SaveChangesAsync();
            await db.Set<RecoveryCode>().Where(r => r.UserId == userId).ExecuteDeleteAsync();
            await db.Set<Passkey>().Where(p => p.UserId == userId).ExecuteDeleteAsync();
            await tx.CommitAsync();
        }
        PasswordThrottle.ClearUser(userId);
        await Log(ctx, u, "admin.reset-security", reason);
        return TypedResults.NoContent();
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> AdminDeleteUser(Guid userId, AdminActionRequest req, HttpContext ctx, AppDbContext db, IUserMemberships memberships)
    {
        var (u, error, reason) = await Target(ctx, db, userId, req.Reason);
        if (error is not null) return error;
        var who = $"{u!.DisplayName} <{u.Email}>";
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            // Same order as self-delete: the delete locks the row, so a handover to this user can't slip in after the count.
            db.Remove(u);
            await db.SaveChangesAsync();
            var owned = await memberships.CountOwnedAsync(userId);
            if (owned > 0)
                return Problems.Conflict("Owns design systems", $"{u.DisplayName} owns {owned} design system{(owned == 1 ? "" : "s")}. Hand {(owned == 1 ? "it" : "them")} over first.");
            await memberships.RemoveUserAsync(userId);
            await db.Set<AccountEvent>().Where(e => e.UserId == userId && e.ActorId == null).ExecuteDeleteAsync();
            await tx.CommitAsync();
        }
        db.ChangeTracker.Clear();
        await AccountEvents.RecordAsync(ctx, userId, "admin.delete", $"{who} · {reason}", AdminId(ctx));
        return TypedResults.NoContent();
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> SetAdmin(Guid userId, AdminRoleRequest req, HttpContext ctx, AppDbContext db)
    {
        var (u, error, reason) = await Target(ctx, db, userId, req.Reason, adminsToo: true);
        if (error is not null) return error;
        if (!req.IsAdmin && IsEnvAdmin(u!)) return Problems.BadRequest("This admin is set by the server (Admin__Emails) and can only be removed there.");
        if (req.IsAdmin && u!.SuspendedAt is not null) return Problems.BadRequest("Reactivate the account first.");
        if (u!.IsAdmin == req.IsAdmin) return TypedResults.NoContent();
        u.IsAdmin = req.IsAdmin;
        await db.SaveChangesAsync();
        await Log(ctx, u, req.IsAdmin ? "admin.grant" : "admin.revoke", reason);
        return TypedResults.NoContent();
    }

    /// <summary>Moves a design system from a user (for example, one being deleted) to someone else. The previous owner stays on as an editor.</summary>
    private static async Task<Results<NoContent, ProblemHttpResult>> HandOver(Guid designSystemId, AdminHandOverRequest req, HttpContext ctx, AppDbContext db, IUserMemberships memberships)
    {
        var (from, error, reason) = await Target(ctx, db, req.FromUserId, req.Reason);
        if (error is not null) return error;
        if (await db.Set<User>().AsNoTracking().SingleOrDefaultAsync(x => x.Id == req.ToUserId) is not { } to) return Problems.NotFound("The new owner wasn't found.");
        if (to.SuspendedAt is not null) return Problems.BadRequest($"{to.DisplayName}'s account is suspended.");
        var name = (await memberships.ListAsync(from!.Id)).FirstOrDefault(d => d.Id == designSystemId)?.Name ?? designSystemId.ToString();
        if (await memberships.HandOverAsync(designSystemId, from.Id, to.Id) is { } why) return Problems.BadRequest(why);
        await Log(ctx, from, "admin.hand-over", $"“{name}” to {to.DisplayName} <{to.Email}> · {reason}");
        return TypedResults.NoContent();
    }
}
