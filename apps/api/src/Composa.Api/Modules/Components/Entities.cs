using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Composa.Api.Modules.Components;

public class Component
{
    public Guid Id { get; set; }
    public Guid DesignSystemId { get; set; }
    public string Name { get; set; } = "";
    public string Group { get; set; } = "";
    public string? Subtitle { get; set; }
    public int Height { get; set; }
    public string Readme { get; set; } = "";
    public string PreviewHtml { get; set; } = "";
    public int Version { get; set; } = 1;
    public DateTime UpdatedAt { get; set; }
}

public class ComponentStyles
{
    public Guid DesignSystemId { get; set; }
    public string Css { get; set; } = "";
    public int Version { get; set; } = 1;
    public DateTime UpdatedAt { get; set; }
}

public class ComponentConfiguration : IEntityTypeConfiguration<Component>
{
    public void Configure(EntityTypeBuilder<Component> b)
    {
        b.ToTable("Components");
        b.HasKey(x => x.Id);
        b.Property(x => x.Name).HasMaxLength(100).IsRequired();
        b.Property(x => x.Group).HasMaxLength(100).IsRequired();
        b.Property(x => x.Subtitle).HasMaxLength(200);
        b.Property(x => x.Readme).HasColumnType("longtext");
        b.Property(x => x.PreviewHtml).HasColumnType("longtext");
        b.Property(x => x.Version).IsConcurrencyToken();
        b.HasIndex(x => new { x.DesignSystemId, x.Name }).IsUnique();
    }
}

public class ComponentStylesConfiguration : IEntityTypeConfiguration<ComponentStyles>
{
    public void Configure(EntityTypeBuilder<ComponentStyles> b)
    {
        b.ToTable("ComponentStyles");
        b.HasKey(x => x.DesignSystemId);
        b.Property(x => x.Css).HasColumnType("longtext");
        b.Property(x => x.Version).IsConcurrencyToken();
    }
}
