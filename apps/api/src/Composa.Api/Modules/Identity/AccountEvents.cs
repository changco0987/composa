using Composa.Api.Shared;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Modules.Identity;

/// <summary>Writes <see cref="AccountEvent"/>s. Call after the change itself is saved: this saves the context.</summary>
internal static class AccountEvents
{
    public static readonly TimeSpan Keep = TimeSpan.FromDays(90);

    /// <remarks>
    /// Admin actions are saved before the request ends (the admin log must not miss one). A user's own events are written in
    /// the background: a failed write can't break a sign-in, and a wrong password costs the same time as an unknown email.
    /// </remarks>
    public static async Task RecordAsync(HttpContext ctx, Guid userId, string type, string detail = "", Guid? actorId = null)
    {
        var e = new AccountEvent
        {
            Id = Guid.NewGuid(), UserId = userId, At = DateTime.UtcNow, Type = type, Detail = detail.Length > 500 ? detail[..500] : detail,
            Network = actorId is null ? PasswordThrottle.Network(ctx.Connection.RemoteIpAddress) : null, ActorId = actorId,
        };
        if (actorId is not null)
        {
            var db = ctx.RequestServices.GetRequiredService<AppDbContext>();
            db.Add(e);
            await db.SaveChangesAsync();
            return;
        }
        var scopes = ctx.RequestServices.GetRequiredService<IServiceScopeFactory>();
        var log = ctx.RequestServices.GetRequiredService<ILogger<AccountEvent>>();
        _ = Task.Run(async () =>
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.Add(e);
                await db.SaveChangesAsync();
            }
            catch (Exception ex) { log.LogWarning(ex, "Couldn't record account event {Type}", e.Type); }
        });
    }
}

/// <summary>Once a day: drops users' own events older than 90 days. Admin actions stay.</summary>
internal sealed class AccountEventCleanup(IServiceScopeFactory scopes, ILogger<AccountEventCleanup> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromDays(1));
        do
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var cutoff = DateTime.UtcNow - AccountEvents.Keep;
                await scope.ServiceProvider.GetRequiredService<AppDbContext>().Set<AccountEvent>()
                    .Where(e => e.ActorId == null && e.At < cutoff).ExecuteDeleteAsync(stop);
            }
            catch (Exception ex) when (ex is not OperationCanceledException) { log.LogWarning(ex, "Account event cleanup failed"); }
        } while (await timer.WaitForNextTickAsync(stop));
    }
}
