namespace Composa.Api.Modules.Identity.Contracts;

/// <summary>The signed-in user. <see cref="Id"/> throws when nobody is signed in (use only on authorized endpoints).</summary>
public interface ICurrentUser
{
    Guid Id { get; }
    string DisplayName { get; }
}

public sealed record UserInfo(Guid Id, string Email, string DisplayName);

public interface IUserDirectory
{
    Task<Dictionary<Guid, UserInfo>> GetUsersAsync(IEnumerable<Guid> ids, CancellationToken ct = default);
}
