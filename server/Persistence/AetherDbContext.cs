using Aether.Islands;
using Microsoft.EntityFrameworkCore;

namespace Aether.Persistence;

public sealed class AetherDbContext(DbContextOptions<AetherDbContext> options) : DbContext(options)
{
    public DbSet<IslandBuilding> Buildings => Set<IslandBuilding>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        var building = modelBuilder.Entity<IslandBuilding>();
        building.HasKey(b => new { b.PlayerId, b.SlotId });
        building.Property(b => b.SlotId).HasMaxLength(16);
        building.Property(b => b.BuildingId).HasMaxLength(40);
    }
}
