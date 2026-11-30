namespace Aether.Islands;

public sealed class IslandBuilding
{
    public Guid PlayerId { get; set; }
    public string SlotId { get; set; } = "";
    public string BuildingId { get; set; } = "";
    public int Level { get; set; }
    public DateTimeOffset ReadyAt { get; set; }
}
