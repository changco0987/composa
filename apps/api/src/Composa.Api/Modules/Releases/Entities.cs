using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Composa.Api.Modules.Releases;

public class ReleaseVersion
{
    public Guid Id { get; set; }
    public Guid DesignSystemId { get; set; }
    public int Number { get; set; }
    public string Notes { get; set; } = "";
    public Guid PublishedById { get; set; }
    public DateTime PublishedAt { get; set; }
    public string Snapshot { get; set; } = "{}";
}

public class ReleaseVersionConfiguration : IEntityTypeConfiguration<ReleaseVersion>
{
    public void Configure(EntityTypeBuilder<ReleaseVersion> b)
    {
        b.ToTable("ReleaseVersions");
        b.HasKey(x => x.Id);
        b.Property(x => x.Notes).HasColumnType("text");
        b.Property(x => x.Snapshot).HasColumnType("json");
        b.HasIndex(x => new { x.DesignSystemId, x.Number }).IsUnique();
    }
}
