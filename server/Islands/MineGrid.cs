using System.Text.Json;

namespace Aether.Islands;

internal sealed class MineGrid
{
    private const int Cell = 3;
    private const int Side = 7;

    private static readonly Grid Terrain = JsonSerializer.Deserialize<Grid>(
        File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Islands", "sylvaris-grid.json")))
        ?? throw new InvalidOperationException("La grille de Sylvaris est indisponible.");

    public static bool Contains(double x, double z)
    {
        var i = (x - Terrain.OriginX) / Cell - Side / 2.0;
        var k = (z - Terrain.OriginZ) / Cell - Side / 2.0;
        var column = (int)Math.Round(i);
        var row = (int)Math.Round(k);
        if (Math.Abs(i - column) > 0.001 || Math.Abs(k - row) > 0.001) return false;

        for (var y = row; y < row + Side; y++)
        {
            if (y < 0 || y >= Terrain.Rows.Length || column < 0 || column + Side > Terrain.Rows[y].Length)
                return false;
            for (var xIndex = column; xIndex < column + Side; xIndex++)
            {
                if (Terrain.Rows[y][xIndex] != '1') return false;
            }
        }
        return true;
    }

    private sealed record Grid(int OriginX, int OriginZ, string[] Rows);
}
