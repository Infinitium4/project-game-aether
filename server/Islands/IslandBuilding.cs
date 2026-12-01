namespace Aether.Islands;

/// <summary>
/// Bâtiment posé sur l'île d'un joueur. Les bâtiments de la grille (maison, ferme, mine, hôtel de
/// ville) sont libres sur l'île ; le port reste aimanté à son emplacement BUILD_PORT (SlotId).
/// </summary>
public sealed class IslandBuilding
{
    public Guid Id { get; set; }
    public Guid PlayerId { get; set; }
    public string BuildingId { get; set; } = "";
    /// <summary>Emplacement d'ancrage (BUILD_PORT pour le port), null sur la grille.</summary>
    public string? SlotId { get; set; }
    /// <summary>Position du pivot du modèle (m) et rotation autour de l'axe vertical (rad).</summary>
    public double X { get; set; }
    public double Y { get; set; }
    public double Z { get; set; }
    public double Angle { get; set; }
    /// <summary>Emprise au sol : centre, demi-largeur, demi-profondeur (m) et rotation (rad).</summary>
    public double FootX { get; set; }
    public double FootZ { get; set; }
    public double HalfWidth { get; set; }
    public double HalfDepth { get; set; }
    public double FootAngle { get; set; }
    public int Level { get; set; }
    public DateTimeOffset ReadyAt { get; set; }
    public DateTimeOffset? ProductionCursor { get; set; }
    public long HarvestVersion { get; set; }
}
