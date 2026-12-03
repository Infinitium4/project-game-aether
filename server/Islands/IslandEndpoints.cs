using Aether.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Aether.Islands;

public static class IslandEndpoints
{
    private const string PlayerCookie = "aether-island";
    /// <summary>Taille d'une case de la grille de construction (m), comme GRID_CELL du client.</summary>
    private const double Cell = 3;
    /// <summary>Durée d'un chantier de niveau 1, comme BUILD_SECONDS du client.</summary>
    private static readonly TimeSpan BuildTime = TimeSpan.FromSeconds(3);
    private const int MaxBuildings = 80;
    /// <summary>Distance maximale au centre de l'île (m) : au-delà, la position est refusée.</summary>
    private const double MaxDistance = 400;

    /// <summary>Côté de l'emprise en cases (bâtiments de la grille), comme catalog.ts du client.</summary>
    private static readonly Dictionary<string, int> GridCells = new(StringComparer.Ordinal)
    {
        ["maison"] = 4, ["ferme"] = 6, ["mine-de-cristal"] = 7, ["hotel-de-ville"] = 8, ["canon"] = 3,
    };
    /// <summary>Bâtiments aimantés à un emplacement d'ancrage, et l'emplacement accepté.</summary>
    private static readonly Dictionary<string, string> SlotBuildings = new(StringComparer.Ordinal)
    {
        ["port"] = "BUILD_PORT",
    };

    public static void MapIsland(this WebApplication app, bool configured)
    {
        if (!configured)
        {
            app.MapGet("/api/island", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            app.MapPost("/api/island/buildings", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            app.MapPost("/api/island/buildings/{id:guid}/harvest", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            app.MapDelete("/api/island/buildings", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            app.MapGet("/api/island/save", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            app.MapPut("/api/island/save", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            app.MapPut("/api/island/name", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            app.MapGet("/api/island/players", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            app.MapGet("/api/island/players/{id:guid}", () => Results.Problem("Sauvegarde indisponible.", statusCode: 503));
            return;
        }

        app.MapGet("/api/island", async (HttpContext http, AetherDbContext db, MineProduction mineProduction, CancellationToken token) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            var player = ReadPlayer(http) ?? CreatePlayer(http);
            var buildings = await db.Buildings.AsNoTracking().Where(b => b.PlayerId == player)
                .OrderBy(b => b.ReadyAt).ThenBy(b => b.Id).ToListAsync(token);
            var serverTime = Now();
            return Results.Ok(new { buildings = buildings.Select(State), serverTime, economy = await Economy(db, player, mineProduction, serverTime, token) });
        });

        app.MapPost("/api/island/buildings/{id:guid}/harvest", async (
            Guid id, HarvestRequest request, HttpContext http, AetherDbContext db, MineProduction production, CancellationToken token) =>
        {
            var player = ReadPlayer(http);
            if (player is null) return Results.Unauthorized();
            if (request.Version is null || request.Version < 0) return Results.BadRequest();

            await using var transaction = await db.Database.BeginTransactionAsync(token);
            await LockPlayer(db, player.Value, token);
            var mine = await db.Buildings.SingleOrDefaultAsync(
                b => b.PlayerId == player && b.Id == id && b.BuildingId == MineProduction.BuildingId, token);
            if (mine is null) return Results.NotFound();

            var now = Now();
            var harvested = production.Harvest(mine, request.Version.Value, now);
            if (harvested > 0)
            {
                var wallet = await GetWallet(db, player.Value, token);
                wallet.Balance += harvested;
                await db.SaveChangesAsync(token);
            }
            var economy = await Economy(db, player.Value, production, now, token);
            await transaction.CommitAsync(token);
            return Results.Ok(new { harvested, economy });
        });

        app.MapPost("/api/island/buildings", async (PlaceBuilding request, HttpContext http, AetherDbContext db, CancellationToken token) =>
        {
            var player = ReadPlayer(http);
            if (player is null)
                return Results.Problem("Ouvre ton île avant de construire.", statusCode: 401);
            var problem = Validate(request);
            if (problem is not null) return Results.Problem(problem, statusCode: 400);
            var foot = request.Footprint!;
            var candidate = new Rect(foot.X, foot.Z, foot.Hw, foot.Hd, foot.Angle);

            await using var transaction = await db.Database.BeginTransactionAsync(token);
            // Verrou par joueur : deux poses simultanées sont vérifiées l'une après l'autre.
            await LockPlayer(db, player.Value, token);
            var existing = await db.Buildings.Where(b => b.PlayerId == player).ToListAsync(token);
            if (existing.Count >= MaxBuildings)
                return Results.Problem("L'île est pleine.", statusCode: 409);
            if (request.SlotId is not null && existing.Any(b => b.SlotId == request.SlotId))
                return Results.Problem("Cet emplacement est déjà occupé.", statusCode: 409);
            if (existing.Any(b => Overlaps(candidate, new Rect(b.FootX, b.FootZ, b.HalfWidth, b.HalfDepth, b.FootAngle))))
                return Results.Problem("Ce bâtiment touche un autre bâtiment.", statusCode: 409);

            var price = request.BuildingId switch { "port" => 100, "hotel-de-ville" => 200, _ => 0 };
            var balance = await ReadBalance(db, player.Value, token);
            if (balance < price)
                return Results.Problem("Solde de cristaux insuffisant.", statusCode: 409);
            if (price > 0)
                (await GetWallet(db, player.Value, token)).Balance = balance -= price;

            var serverTime = Now();
            var building = new IslandBuilding
            {
                Id = Guid.NewGuid(), PlayerId = player.Value, BuildingId = request.BuildingId!, SlotId = request.SlotId,
                X = request.X, Y = request.Y, Z = request.Z, Angle = request.Angle,
                FootX = foot.X, FootZ = foot.Z, HalfWidth = foot.Hw, HalfDepth = foot.Hd, FootAngle = foot.Angle,
                Level = 1, ReadyAt = serverTime + BuildTime,
            };
            db.Buildings.Add(building);
            try
            {
                await db.SaveChangesAsync(token);
                await transaction.CommitAsync(token);
            }
            catch (DbUpdateException error) when (error.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
            {
                return Results.Problem("Cet emplacement est déjà occupé.", statusCode: 409);
            }
            return Results.Json(new { building = State(building), serverTime, balance }, statusCode: 201);
        });

        app.MapDelete("/api/island/buildings", async (HttpContext http, AetherDbContext db, CancellationToken token) =>
        {
            var player = ReadPlayer(http);
            if (player is null)
                return Results.Problem("Ouvre ton île avant de la vider.", statusCode: 401);
            await using var transaction = await db.Database.BeginTransactionAsync(token);
            await LockPlayer(db, player.Value, token);
            await db.Buildings.Where(b => b.PlayerId == player).ExecuteDeleteAsync(token);
            await transaction.CommitAsync(token);
            return Results.NoContent();
        });

        // Sauvegarde complète de la partie (voir PlayerSave). Le cookie du joueur est créé à la lecture.
        app.MapGet("/api/island/save", async (HttpContext http, AetherDbContext db, CancellationToken token) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            var player = ReadPlayer(http) ?? CreatePlayer(http);
            var save = await db.Saves.AsNoTracking().SingleOrDefaultAsync(s => s.PlayerId == player, token);
            return save is null
                ? Results.Ok(new { data = (string?)null, stamp = 0L, publicId = (Guid?)null, name = (string?)null })
                : Results.Ok(new { data = save.Data, stamp = save.Stamp, publicId = (Guid?)save.PublicId, name = save.Name });
        });

        app.MapPut("/api/island/save", async (SaveRequest request, HttpContext http, AetherDbContext db, CancellationToken token) =>
        {
            var player = ReadPlayer(http);
            if (player is null) return Results.Problem("Ouvre ton île avant de sauvegarder.", statusCode: 401);
            if (request.Data is null || request.Data.Length > PlayerSave.MaxLength || request.Stamp is null or < 0)
                return Results.BadRequest();
            int? level;
            try
            {
                using var json = System.Text.Json.JsonDocument.Parse(request.Data);
                if (json.RootElement.ValueKind != System.Text.Json.JsonValueKind.Object) return Results.BadRequest();
                level = ReadLevel(json.RootElement);
            }
            catch (System.Text.Json.JsonException) { return Results.BadRequest(); }

            await using var transaction = await db.Database.BeginTransactionAsync(token);
            await LockPlayer(db, player.Value, token);
            var save = await db.Saves.SingleOrDefaultAsync(s => s.PlayerId == player, token);
            if (save is null) db.Saves.Add(save = new PlayerSave { PlayerId = player.Value });
            // Une sauvegarde plus ancienne (autre onglet en retard) n'écrase pas la plus récente.
            if (request.Stamp.Value >= save.Stamp)
            {
                save.Data = request.Data;
                save.Stamp = request.Stamp.Value;
                save.UpdatedAt = Now();
                if (level is not null) save.Level = level.Value;
                await db.SaveChangesAsync(token);
            }
            await transaction.CommitAsync(token);
            return Results.Ok(new { stamp = save.Stamp, publicId = save.PublicId, name = save.Name });
        });

        app.MapPut("/api/island/name", async (NameRequest request, HttpContext http, AetherDbContext db, CancellationToken token) =>
        {
            var player = ReadPlayer(http);
            if (player is null) return Results.Problem("Ouvre ton île avant de choisir un nom.", statusCode: 401);
            var name = string.Join(' ', (request.Name ?? "").Split(default(char[]), StringSplitOptions.RemoveEmptyEntries));
            if (name.Length is < 2 or > PlayerSave.MaxNameLength || name.Any(char.IsControl))
                return Results.Problem($"Le nom doit faire de 2 à {PlayerSave.MaxNameLength} caractères.", statusCode: 400);
            await using var transaction = await db.Database.BeginTransactionAsync(token);
            await LockPlayer(db, player.Value, token);
            var save = await db.Saves.SingleOrDefaultAsync(s => s.PlayerId == player, token);
            if (save is null) db.Saves.Add(save = new PlayerSave { PlayerId = player.Value, UpdatedAt = Now() });
            save.Name = name;
            await db.SaveChangesAsync(token);
            await transaction.CommitAsync(token);
            return Results.Ok(new { name, publicId = save.PublicId });
        });

        // Îles des autres joueurs : la liste, puis la visite d'une île (lecture seule, sans le cookie secret).
        app.MapGet("/api/island/players", async (HttpContext http, AetherDbContext db, CancellationToken token) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            var player = ReadPlayer(http);
            var players = await db.Saves.AsNoTracking().OrderByDescending(s => s.UpdatedAt).Take(50)
                .Select(s => new { id = s.PublicId, name = s.Name, level = s.Level, updatedAt = s.UpdatedAt, me = s.PlayerId == player })
                .ToListAsync(token);
            return Results.Ok(new { players });
        });

        app.MapGet("/api/island/players/{id:guid}", async (
            Guid id, HttpContext http, AetherDbContext db, MineProduction mineProduction, CancellationToken token) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            var save = await db.Saves.AsNoTracking().SingleOrDefaultAsync(s => s.PublicId == id, token);
            if (save is null) return Results.NotFound();
            var buildings = await db.Buildings.AsNoTracking().Where(b => b.PlayerId == save.PlayerId)
                .OrderBy(b => b.ReadyAt).ThenBy(b => b.Id).ToListAsync(token);
            var serverTime = Now();
            return Results.Ok(new
            {
                name = save.Name, level = save.Level, data = save.Data,
                buildings = buildings.Select(State), serverTime,
                economy = await Economy(db, save.PlayerId, mineProduction, serverTime, token),
            });
        });
    }

    /// <summary>Message d'erreur si la demande est invalide, sinon null.</summary>
    private static string? Validate(PlaceBuilding request)
    {
        if (request.BuildingId is null) return "Bâtiment inconnu.";
        var foot = request.Footprint;
        if (foot is null) return "Emprise manquante.";
        double[] numbers = [request.X, request.Y, request.Z, request.Angle, foot.X, foot.Z, foot.Hw, foot.Hd, foot.Angle];
        if (numbers.Any(n => !double.IsFinite(n))) return "Position invalide.";
        if (Math.Abs(request.X) > MaxDistance || Math.Abs(request.Z) > MaxDistance || Math.Abs(request.Y) > MaxDistance
            || Math.Abs(foot.X) > MaxDistance || Math.Abs(foot.Z) > MaxDistance)
            return "Position hors de l'île.";
        if (GridCells.TryGetValue(request.BuildingId, out var cells))
        {
            if (request.SlotId is not null) return "Ce bâtiment se pose sur la grille, pas sur un emplacement.";
            var half = cells * Cell / 2;
            if (Math.Abs(foot.Hw - half) > 0.01 || Math.Abs(foot.Hd - half) > 0.01 || Math.Abs(foot.Angle) > 1e-6)
                return $"L'emprise doit faire {cells}×{cells} cases.";
            if (request.BuildingId == MineProduction.BuildingId && !MineGrid.Contains(foot.X, foot.Z))
                return "Les 49 cases de la mine doivent être dans la zone constructible de Sylvaris.";
            return null;
        }
        if (SlotBuildings.TryGetValue(request.BuildingId, out var slot))
        {
            if (request.SlotId != slot) return "Ce bâtiment se pose sur son emplacement au bord de l'île.";
            if (foot.Hw <= 0 || foot.Hd <= 0 || foot.Hw > 30 || foot.Hd > 30) return "Emprise invalide.";
            return null;
        }
        return "Bâtiment inconnu.";
    }

    private sealed record Rect(double X, double Z, double Hw, double Hd, double Angle);

    /// <summary>
    /// Vrai si les deux emprises se chevauchent (axes séparateurs, même calcul que placement.ts du
    /// client). Deux bâtiments peuvent se toucher bord à bord, comme dans le client (écart 0).
    /// </summary>
    private static bool Overlaps(Rect a, Rect b)
    {
        const double tolerance = 0.01;
        var cornersA = Corners(a);
        var cornersB = Corners(b);
        foreach (var (x, z) in Axes(a).Concat(Axes(b)))
        {
            var pa = cornersA.Select(c => c.X * x + c.Z * z).ToArray();
            var pb = cornersB.Select(c => c.X * x + c.Z * z).ToArray();
            if (pa.Max() <= pb.Min() + tolerance || pb.Max() <= pa.Min() + tolerance) return false;
        }
        return true;
    }

    /// <summary>Axes X et Z locaux du rectangle (rotation.y de Babylon).</summary>
    private static (double X, double Z)[] Axes(Rect r) =>
        [(Math.Cos(r.Angle), -Math.Sin(r.Angle)), (Math.Sin(r.Angle), Math.Cos(r.Angle))];

    private static (double X, double Z)[] Corners(Rect r)
    {
        var (ax, az) = (Axes(r)[0], Axes(r)[1]);
        (int I, int J)[] signs = [(-1, -1), (1, -1), (1, 1), (-1, 1)];
        return signs.Select(k => (
            r.X + ax.X * r.Hw * k.I + az.X * r.Hd * k.J,
            r.Z + ax.Z * r.Hw * k.I + az.Z * r.Hd * k.J)).ToArray();
    }

    private static Task<int> LockPlayer(AetherDbContext db, Guid player, CancellationToken token) =>
        db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({BitConverter.ToInt64(player.ToByteArray(), 0)})", token);

    private static async Task<long> ReadBalance(AetherDbContext db, Guid player, CancellationToken token) =>
        await db.CrystalWallets.AsNoTracking().Where(w => w.PlayerId == player)
            .Select(w => (long?)w.Balance).SingleOrDefaultAsync(token) ?? CrystalWallet.StartingBalance;

    private static async Task<CrystalWallet> GetWallet(AetherDbContext db, Guid player, CancellationToken token) =>
        await db.CrystalWallets.SingleOrDefaultAsync(w => w.PlayerId == player, token) ??
            db.CrystalWallets.Add(new CrystalWallet { PlayerId = player }).Entity;

    private static async Task<EconomyState> Economy(
        AetherDbContext db, Guid player, MineProduction production, DateTimeOffset now, CancellationToken token)
    {
        var mines = await db.Buildings.AsNoTracking().Where(b => b.PlayerId == player && b.BuildingId == MineProduction.BuildingId)
            .ToListAsync(token);
        return new EconomyState(await ReadBalance(db, player, token), production.PerHour, production.Capacity,
            mines.Select(mine => new MineState(mine.Id, production.Stored(mine, now), mine.HarvestVersion)).ToArray());
    }

    private sealed record HarvestRequest(long? Version);
    private sealed record SaveRequest(string? Data, long? Stamp);
    private sealed record NameRequest(string? Name);

    /// <summary>Niveau du joueur dans la sauvegarde (clé « aether-partie-v1 », champ economy.level), ou null.</summary>
    private static int? ReadLevel(System.Text.Json.JsonElement data)
    {
        if (!data.TryGetProperty("aether-partie-v1", out var raw) || raw.ValueKind != System.Text.Json.JsonValueKind.String) return null;
        try
        {
            using var partie = System.Text.Json.JsonDocument.Parse(raw.GetString()!);
            return partie.RootElement.ValueKind == System.Text.Json.JsonValueKind.Object
                && partie.RootElement.TryGetProperty("economy", out var economy)
                && economy.ValueKind == System.Text.Json.JsonValueKind.Object
                && economy.TryGetProperty("level", out var level) && level.TryGetInt32(out var value)
                ? Math.Clamp(value, 1, 999) : null;
        }
        catch (System.Text.Json.JsonException) { return null; }
    }
    private sealed record MineState(Guid Id, int Stored, long Version);
    private sealed record EconomyState(long Balance, int PerHour, int Capacity, MineState[] Mines);

    private static DateTimeOffset Now() => DateTimeOffset.FromUnixTimeMilliseconds(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

    private static BuildingState State(IslandBuilding b) => new(
        b.Id, b.BuildingId, b.SlotId, b.X, b.Y, b.Z, b.Angle,
        new Footprint(b.FootX, b.FootZ, b.HalfWidth, b.HalfDepth, b.FootAngle), b.Level, b.ReadyAt);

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

    public sealed record Footprint(double X, double Z, double Hw, double Hd, double Angle);
    private sealed record PlaceBuilding(string? BuildingId, string? SlotId, double X, double Y, double Z, double Angle, Footprint? Footprint);
    private sealed record BuildingState(Guid Id, string BuildingId, string? SlotId, double X, double Y, double Z, double Angle,
        Footprint Footprint, int Level, DateTimeOffset ReadyAt);
}
