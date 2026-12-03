namespace Aether.Islands;

/// <summary>
/// Sauvegarde complète de la partie d'un joueur : l'état que le client gardait dans le navigateur
/// (ressources, niveau, XP, Voie, niveaux et chantiers des bâtiments, étape du tutoriel…), stocké tel
/// quel en JSON. Le client reste maître du contenu ; le serveur le garde pour le retrouver partout.
/// </summary>
public sealed class PlayerSave
{
    public const int MaxLength = 512 * 1024;
    public const int MaxNameLength = 24;
    /// <summary>Identifiant secret (cookie du joueur) : ne jamais l'envoyer à un autre joueur.</summary>
    public Guid PlayerId { get; set; }
    /// <summary>Identifiant montré aux autres joueurs pour visiter cette île.</summary>
    public Guid PublicId { get; set; } = Guid.NewGuid();
    /// <summary>Pseudo choisi par le joueur (null : « Île sans nom »).</summary>
    public string? Name { get; set; }
    /// <summary>Niveau du joueur, lu dans la sauvegarde, pour la liste des îles.</summary>
    public int Level { get; set; } = 1;
    /// <summary>Objet JSON « clé du navigateur → valeur ».</summary>
    public string Data { get; set; } = "{}";
    /// <summary>Horodatage (ms) de la dernière modification côté client, pour choisir la plus récente.</summary>
    public long Stamp { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
