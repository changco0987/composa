namespace Composa.Api.Modules.Identity.Contracts;

/// <summary>The signed-in user. <see cref="Id"/> throws when nobody is signed in (use only on authorized endpoints).</summary>
public interface ICurrentUser
{
    Guid Id { get; }
    string DisplayName { get; }
}

public sealed record UserInfo(Guid Id, string Email, string DisplayName, long? AvatarVersion = null, bool ShowPresence = true, bool EmailVerified = false);

public interface IUserDirectory
{
    /// <summary>Whether this server can verify emails at all (Google sign-in is set up). Without it, nobody's email is verified.</summary>
    Task<bool> VerifiesEmailsAsync();
    Task<Dictionary<Guid, UserInfo>> GetUsersAsync(IEnumerable<Guid> ids, CancellationToken ct = default);
    /// <summary>Inside a transaction: share-locks the user's row until commit, so the account can't be deleted meanwhile. False if it no longer exists.</summary>
    Task<bool> LockAsync(Guid userId, CancellationToken ct = default);
}
