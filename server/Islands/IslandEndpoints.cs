using Aether.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Aether.Islands;

public static class IslandEndpoints
{
    private const string PlayerCookie = "aether-island";
    private const double SlotRadius = 5.6;
    private static readonly HashSet<string> Slots = Enumerable.Range(1, 8)
        .Select(index => $"BUILD_{index:00}").ToHashSet(StringComparer.Ordinal);
    private static readonly Dictionary<string, int> BuildingRadii = new(StringComparer.Ordinal)
    {
        ["maison"] = 5, ["mine-de-cristal"] = 8, ["ferme"] = 9, ["hotel-de-ville"] = 11
    };

    public static void MapIsland(this WebApplication app, bool configured)
    {
        if (!configured)
        {
            app.MapGet("/api/island", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            app.MapPost("/api/island/buildings", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            return;
        }

        app.MapGet("/api/island", async (HttpContext http, AetherDbContext db, CancellationToken token) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            var player = ReadPlayer(http) ?? CreatePlayer(http);
            var buildings = await db.Buildings.AsNoTracking().Where(b => b.PlayerId == player)
                .OrderBy(b => b.SlotId).Select(b => new BuildingState(b.SlotId, b.BuildingId, b.Level, b.ReadyAt))
                .ToListAsync(token);
            return Results.Ok(new { buildings, serverTime = DateTimeOffset.UtcNow });
        });

        app.MapPost("/api/island/buildings", async (PlaceBuilding request, HttpContext http, AetherDbContext db, CancellationToken token) =>
        {
            var player = ReadPlayer(http);
            if (player is null)
                return Results.Problem("Ouvre ton île avant de construire.", statusCode: 401);
            if (request.SlotId is null || !Slots.Contains(request.SlotId))
                return Results.Problem("Emplacement inconnu.", statusCode: 400);
            if (request.BuildingId is null || !BuildingRadii.TryGetValue(request.BuildingId, out var radius))
                return Results.Problem("Bâtiment inconnu.", statusCode: 400);
            if (radius > SlotRadius)
                return Results.Problem("Cet emplacement est trop petit pour ce bâtiment.", statusCode: 422);

            var serverTime = DateTimeOffset.FromUnixTimeMilliseconds(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            var building = new IslandBuilding
            {
                PlayerId = player.Value, SlotId = request.SlotId, BuildingId = request.BuildingId,
                Level = 1, ReadyAt = serverTime.AddSeconds(3)
            };
            db.Buildings.Add(building);
            try
            {
                await db.SaveChangesAsync(token);
            }
            catch (DbUpdateException error) when (error.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
            {
                return Results.Problem("Cet emplacement est déjà occupé.", statusCode: 409);
            }
            return Results.Json(new
            {
                building = new BuildingState(building.SlotId, building.BuildingId, building.Level, building.ReadyAt),
                serverTime
            }, statusCode: 201);
        });
    }

    private static Guid? ReadPlayer(HttpContext http) =>
        Guid.TryParseExact(http.Request.Cookies[PlayerCookie], "N", out var player) && player != Guid.Empty ? player : null;

    private static Guid CreatePlayer(HttpContext http)
    {
        var player = Guid.NewGuid();
        http.Response.Cookies.Append(PlayerCookie, player.ToString("N"), new CookieOptions
        {
            HttpOnly = true, Secure = http.Request.IsHttps, SameSite = SameSiteMode.Strict,
            Path = "/api/island", MaxAge = TimeSpan.FromDays(365)
        });
        return player;
    }

    private sealed record PlaceBuilding(string? SlotId, string? BuildingId);
    private sealed record BuildingState(string SlotId, string BuildingId, int Level, DateTimeOffset ReadyAt);
}
