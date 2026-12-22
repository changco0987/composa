using Composa.Api.Modules.DesignSystems.Contracts;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Composa.Api.Modules.DesignSystems;

public enum MemberRole { Editor = 1, Viewer = 2 }

public class DesignSystem
{
    public Guid Id { get; set; }
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public Guid OwnerId { get; set; }
    public Visibility Visibility { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime DraftChangedAt { get; set; }
    /// <summary>Optimistic version for PATCH. Checked in the UPDATE's WHERE (not an EF token) so draft activity touching DraftChangedAt never conflicts with it.</summary>
    public int Version { get; set; } = 1;
    /// <summary>Set while archived: read-only for everyone and listed only under "Archived".</summary>
    public DateTime? ArchivedAt { get; set; }
}

public class DesignSystemMember
{
    public Guid DesignSystemId { get; set; }
    public Guid UserId { get; set; }
    public MemberRole Role { get; set; }
}

/// <summary>Where one person put a design system in their own home-page list ("custom order").</summary>
public class DesignSystemOrder
{
    public Guid UserId { get; set; }
    public Guid DesignSystemId { get; set; }
    public int Position { get; set; }
}

public class AuditLog
{
    public Guid Id { get; set; }
    public Guid DesignSystemId { get; set; }
    public Guid UserId { get; set; }
    public DateTime At { get; set; }
    public string Action { get; set; } = "";
    public string Summary { get; set; } = "";
}

public class DesignSystemConfiguration : IEntityTypeConfiguration<DesignSystem>
{
    public void Configure(EntityTypeBuilder<DesignSystem> b)
    {
        b.ToTable("DesignSystems");
        b.HasKey(x => x.Id);
        b.Property(x => x.Name).HasMaxLength(100).IsRequired();
        b.Property(x => x.Description).HasMaxLength(500).IsRequired();
        b.Property(x => x.Visibility).HasConversion<string>().HasMaxLength(20);
        b.HasIndex(x => x.OwnerId);
    }
}

public class DesignSystemOrderConfiguration : IEntityTypeConfiguration<DesignSystemOrder>
{
    public void Configure(EntityTypeBuilder<DesignSystemOrder> b)
    {
        b.ToTable("DesignSystemOrders");
        b.HasKey(x => new { x.UserId, x.DesignSystemId });
    }
}

public class DesignSystemMemberConfiguration : IEntityTypeConfiguration<DesignSystemMember>
{
    public void Configure(EntityTypeBuilder<DesignSystemMember> b)
    {
        b.ToTable("DesignSystemMembers");
        b.HasKey(x => new { x.DesignSystemId, x.UserId });
        b.Property(x => x.Role).HasConversion<string>().HasMaxLength(20);
        b.HasIndex(x => x.UserId);
    }
}

public class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog>
{
    public void Configure(EntityTypeBuilder<AuditLog> b)
    {
        b.ToTable("AuditLogs");
        b.HasKey(x => x.Id);
        b.Property(x => x.Action).HasMaxLength(100).IsRequired();
        b.Property(x => x.Summary).HasMaxLength(500).IsRequired();
        b.HasIndex(x => new { x.DesignSystemId, x.At });
    }
}
