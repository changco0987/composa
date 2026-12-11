using Composa.Api.Modules.DesignSystems;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Composa.Api.Shared;

/// <summary>One context, no DbSets: each module registers its entities through its own IEntityTypeConfiguration.</summary>
public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    protected override void ConfigureConventions(ModelConfigurationBuilder b)
    {
        b.Properties<DateTime>().HaveConversion<UtcConverter>();
    }

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.ApplyConfigurationsFromAssembly(typeof(AppDbContext).Assembly);

        // Every table owned by a module that has a DesignSystemId gets a cascading FK to DesignSystems.
        // Declared here (not in the modules) so modules never reference each other's entity types.
        foreach (var et in b.Model.GetEntityTypes().Where(t => t.ClrType != typeof(DesignSystem) && t.FindProperty("DesignSystemId") != null).ToList())
            b.Entity(et.ClrType).HasOne(typeof(DesignSystem)).WithMany().HasForeignKey("DesignSystemId").OnDelete(DeleteBehavior.Cascade);
    }

    private sealed class UtcConverter() : ValueConverter<DateTime, DateTime>(v => v.ToUniversalTime(), v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
}
