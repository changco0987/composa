using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Composa.Api.Modules.Identity;

public class User
{
    public Guid Id { get; set; }
    public string Email { get; set; } = "";
    public string DisplayName { get; set; } = "";
    /// <summary>Empty for an account created with Google that hasn't set a password.</summary>
    public string PasswordHash { get; set; } = "";
    /// <summary>The connected Google account's permanent ID ("sub"); null when Google isn't connected.</summary>
    public string? GoogleId { get; set; }
    /// <summary>The address was proven, by Google saying the account it signed in with has this verified email. A changed email starts unverified.</summary>
    public bool EmailVerified { get; set; }
    /// <summary>Granted in the backoffice. Addresses in <c>Admin:Emails</c> are admins too, whatever this says.</summary>
    public bool IsAdmin { get; set; }
    /// <summary>Set by an admin: no sign-in of any kind works (password, Google, passkey, API key) until reactivated.</summary>
    public DateTime? SuspendedAt { get; set; }
    public string? SuspendedReason { get; set; }
    public int FailedLoginCount { get; set; }
    public DateTime? LockoutEnd { get; set; }
    /// <summary>Lockouts in a row since the last successful sign-in; each doubles the next one.</summary>
    public int LockoutCount { get; set; }
    public DateTime CreatedAt { get; set; }
    /// <summary>Bumped by "sign out everywhere" and password changes; cookies carrying an older value are rejected.</summary>
    public int SessionVersion { get; set; }
    /// <summary>Unix milliseconds of the last avatar upload (cache-busting part of the avatar URL); null = no avatar.</summary>
    public long? AvatarVersion { get; set; }
    /// <summary>Whether others see this user in a design system's "who's here" list.</summary>
    public bool ShowPresence { get; set; } = true;
    /// <summary>Authenticator-app secret, encrypted with Data Protection (base64). Set during setup; only used once <see cref="TwoFactorEnabled"/>.</summary>
    public string? TotpSecret { get; set; }
    public bool TwoFactorEnabled { get; set; }
    /// <summary>The newest 30-second step whose code was accepted, so a code can't be used twice.</summary>
    public long LastTotpStep { get; set; }
}

/// <summary>One browser sign-in. The cookie names it, so signing out deletes it and a copy of the cookie stops working.</summary>
public class UserSession
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public DateTime CreatedAt { get; set; }
    /// <summary>Updated at most hourly; sessions idle longer than the cookie lifetime are deleted at the next sign-in.</summary>
    public DateTime LastSeenAt { get; set; }
}

public class UserSessionConfiguration : IEntityTypeConfiguration<UserSession>
{
    public void Configure(EntityTypeBuilder<UserSession> b)
    {
        b.ToTable("Sessions");
        b.HasKey(x => x.Id);
        b.HasIndex(x => x.UserId);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>
/// Something that happened to an account: a sign-in, a password change, an admin action. A user's own events are kept 90 days;
/// admin actions (<see cref="ActorId"/> set) are kept for good. No foreign key, so admin actions outlive a deleted account.
/// </summary>
public class AccountEvent
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public DateTime At { get; set; }
    public string Type { get; set; } = "";
    public string Detail { get; set; } = "";
    /// <summary>The client network (IPv4 address or IPv6 /64), when the user acted themselves.</summary>
    public string? Network { get; set; }
    /// <summary>The admin who did it, for admin actions.</summary>
    public Guid? ActorId { get; set; }
}

public class AccountEventConfiguration : IEntityTypeConfiguration<AccountEvent>
{
    public void Configure(EntityTypeBuilder<AccountEvent> b)
    {
        b.ToTable("AccountEvents");
        b.HasKey(x => x.Id);
        b.Property(x => x.Type).HasMaxLength(40).IsRequired();
        b.Property(x => x.Detail).HasMaxLength(500).IsRequired();
        b.Property(x => x.Network).HasMaxLength(64);
        b.HasIndex(x => new { x.UserId, x.At });
        b.HasIndex(x => new { x.ActorId, x.At });
        b.HasIndex(x => x.At);
    }
}

/// <summary>Profile picture bytes, kept out of Users so user lookups never load them.</summary>
public class UserAvatar
{
    public Guid UserId { get; set; }
    public string ContentType { get; set; } = "";
    public byte[] Data { get; set; } = [];
}

public class UserAvatarConfiguration : IEntityTypeConfiguration<UserAvatar>
{
    public void Configure(EntityTypeBuilder<UserAvatar> b)
    {
        b.ToTable("UserAvatars");
        b.HasKey(x => x.UserId);
        b.Property(x => x.ContentType).HasMaxLength(50).IsRequired();
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

public class UserConfiguration : IEntityTypeConfiguration<User>
{
    public void Configure(EntityTypeBuilder<User> b)
    {
        b.ToTable("Users");
        b.HasKey(x => x.Id);
        b.Property(x => x.Email).HasMaxLength(254).IsRequired();
        b.Property(x => x.DisplayName).HasMaxLength(100).IsRequired();
        b.Property(x => x.PasswordHash).HasMaxLength(500).IsRequired();
        b.HasIndex(x => x.Email).IsUnique();
        b.Property(x => x.ShowPresence).HasDefaultValue(true);
        b.Property(x => x.TotpSecret).HasMaxLength(500);
        b.Property(x => x.GoogleId).HasMaxLength(255);
        b.HasIndex(x => x.GoogleId).IsUnique(); // MySQL allows many NULLs in a unique index
        b.Property(x => x.SuspendedReason).HasMaxLength(500);
    }
}
