using Aether.Persistence;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
var connection = builder.Configuration.GetConnectionString("Aether");
if (!string.IsNullOrWhiteSpace(connection))
    builder.Services.AddDbContext<AetherDbContext>(options => options.UseNpgsql(connection));

var app = builder.Build();
app.MapGet("/api/health", () => Results.Ok(new { status = "ok" }));
app.MapGet("/api/ready", async (HttpContext context, CancellationToken token) =>
{
    var db = context.RequestServices.GetService<AetherDbContext>();
    return db is not null && await db.Database.CanConnectAsync(token)
        ? Results.Ok(new { status = "ready" })
        : Results.StatusCode(503);
});
app.Run();
