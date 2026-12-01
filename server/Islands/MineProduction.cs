namespace Aether.Islands;

public sealed class MineProduction(IConfiguration configuration)
{
    public const string BuildingId = "mine-de-cristal";
    public int PerHour { get; } = Math.Max(1, configuration.GetValue("Mine:CrystalsPerHour", 100));
    public int Capacity { get; } = Math.Max(1, configuration.GetValue("Mine:Capacity", 500));

    public int Stored(IslandBuilding mine, DateTimeOffset now)
    {
        var elapsed = now - (mine.ProductionCursor ?? mine.ReadyAt);
        return (int)Math.Clamp(Math.Floor(elapsed.TotalHours * PerHour), 0, Capacity);
    }

    // The caller holds the player transaction lock while updating the mine and wallet.
    public int Harvest(IslandBuilding mine, long version, DateTimeOffset now)
    {
        if (mine.HarvestVersion != version) return 0;
        var amount = Stored(mine, now);
        if (amount == 0) return 0;

        mine.ProductionCursor = amount == Capacity ? now :
            (mine.ProductionCursor ?? mine.ReadyAt).AddHours((double)amount / PerHour);
        mine.HarvestVersion++;
        return amount;
    }
}
