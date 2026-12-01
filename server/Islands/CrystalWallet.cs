namespace Aether.Islands;

public sealed class CrystalWallet
{
    public const long StartingBalance = 300;
    public Guid PlayerId { get; set; }
    public long Balance { get; set; } = StartingBalance;
}
