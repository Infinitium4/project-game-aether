using Microsoft.EntityFrameworkCore;
namespace Aether.Persistence;

public sealed class AetherDbContext(DbContextOptions<AetherDbContext> options) : DbContext(options) { }
