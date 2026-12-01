using Aether.Islands;
using Microsoft.EntityFrameworkCore;

namespace Aether.Persistence;

public sealed class AetherDbContext(DbContextOptions<AetherDbContext> options) : DbContext(options)
{
    public DbSet<IslandBuilding> Buildings => Set<IslandBuilding>();

    public DbSet<CrystalWallet> CrystalWallets => Set<CrystalWallet>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<CrystalWallet>().HasKey(wallet => wallet.PlayerId);
        var building = modelBuilder.Entity<IslandBuilding>();
        building.HasKey(b => b.Id);
        building.HasIndex(b => b.PlayerId);
        // Un seul bâtiment par emplacement d'ancrage (le port sur BUILD_PORT).
        building.HasIndex(b => new { b.PlayerId, b.SlotId }).IsUnique().HasFilter("\"SlotId\" IS NOT NULL");
        building.Property(b => b.SlotId).HasMaxLength(16);
        building.Property(b => b.BuildingId).HasMaxLength(40);
    }
}
