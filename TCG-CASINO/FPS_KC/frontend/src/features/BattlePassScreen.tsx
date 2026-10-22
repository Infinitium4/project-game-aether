import { useEffect, useState, type CSSProperties } from 'react';
import type { SignedIn } from '../shared/accounts';
import type { Skin } from '../shared/profile';
import { changeEconomy, cosmetic, COSMETICS, loadEconomy, unlockedTier, type Economy, type EconomyAction } from '../shared/cosmetics';
import { LobbyPreview } from './LobbyPreview';
import { CosmeticGlyph } from './CosmeticGlyph';

export type CosmeticTab = 'pass' | 'locker' | 'shop';
export function BattlePassScreen({ account, skin, initialTab, onBack }: { account: SignedIn; skin: Skin | null; initialTab: CosmeticTab; onBack(): void }) {
  const [tab, setTab] = useState(initialTab);
  const [economy, setEconomy] = useState<Economy | null>(null);
  const [selected, setSelected] = useState(initialTab === 'shop' ? 'phantom' : initialTab === 'locker' ? 'scout' : 'solar');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void loadEconomy(account).then(next => { if (active) { setEconomy(next); setError(''); if (initialTab === 'locker') setSelected(next.equipped_skin); } })
      .catch(error => { if (active) setError(error instanceof Error ? error.message : 'Chargement impossible.'); });
    return () => { active = false; };
  }, [account, retry]);
  const act = async (action: EconomyAction) => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      setEconomy(await changeEconomy(account, action));
      setNotice(action.action === 'claim' ? 'Récompense récupérée !' : action.action === 'buy' ? 'Tenue ajoutée à ton casier !' : 'Tenue équipée pour ta prochaine partie.');
    } catch (error) { setError(error instanceof Error ? error.message : 'Action impossible.'); }
    finally { setBusy(false); }
  };
  const item = cosmetic(selected), level = unlockedTier(economy?.xp ?? 0);
  const progress = level === COSMETICS.tiers.length ? 100 : ((economy?.xp ?? 0) % COSMETICS.xp_per_tier) / COSMETICS.xp_per_tier * 100;
  const owned = economy?.owned_skins.includes(item.id) ?? false;
  const equipped = economy?.equipped_skin === item.id;
  const tier = COSMETICS.tiers.find(t => t.skin_id === item.id);
  const availableClaims = economy ? COSMETICS.tiers.filter(t => t.tier <= level && !economy.claimed_tiers.includes(t.tier)).length : 0;
  const switchTab = (next: CosmeticTab) => {
    setTab(next); setNotice(''); setError('');
    if (next === 'shop') setSelected('phantom');
    if (next === 'locker' && economy) setSelected(economy.equipped_skin);
  };

  return <main className="cosmetic-hub" style={{ '--skin-accent': item.accent } as CSSProperties}>
    <header className="cosmetic-hub__nav">
      <button className="cosmetic-hub__back" onClick={onBack} disabled={busy}>← Le salon</button>
      <nav aria-label="Progression et tenues">{([
        ['pass', 'Passe de combat'], ['locker', 'Casier'], ['shop', 'Boutique'],
      ] as const).map(([key, name]) => <button key={key} aria-current={tab === key ? 'page' : undefined} disabled={busy} onClick={() => switchTab(key)}>{name}{key === 'pass' && availableClaims > 0 && <span className="cosmetic-hub__badge">{availableClaims}</span>}</button>)}</nav>
      <div className="kc-wallet" aria-label={`Solde : ${economy?.coins ?? '…'} Crédits KC`}><span aria-hidden="true">K</span><b>{economy?.coins.toLocaleString('fr-FR') ?? '…'}</b><small>CRÉDITS KC</small></div>
    </header>
    {error && <p className="cosmetic-hub__error" role="alert">{error}{!economy && <button onClick={() => setRetry(retry + 1)}>Réessayer</button>}</p>}
    <p className="cosmetic-hub__notice" role="status">{notice || (!economy && !error ? 'Chargement de ta progression…' : '')}</p>
    <div className="cosmetic-hub__body">
      <section className="cosmetic-hub__content">
        <div className="cosmetic-hub__eyebrow">SAISON 01 <span>GRATUIT · SANS DATE LIMITE</span></div>
        <h1>{tab === 'pass' ? COSMETICS.season : tab === 'locker' ? 'Ton identité.' : 'Change de silhouette.'}</h1>
        <p className="cosmetic-hub__intro">{tab === 'pass' ? 'Entre dans l’arène. Gagne de l’XP. Récupère tes récompenses.' : tab === 'locker' ? 'Toutes les tenues originales. Choisis celle qui te suivra dans l’arène.' : 'Des tenues contre tes crédits gagnés en jouant. Chaque achat est définitif.'}</p>
        {tab === 'pass' ? <>
          <div className="pass-progress"><div><b>PALIER {level} <small>/ {COSMETICS.tiers.length}</small></b><span>{(economy?.xp ?? 0).toLocaleString('fr-FR')} XP {level < COSMETICS.tiers.length && `· ${COSMETICS.xp_per_tier - (economy?.xp ?? 0) % COSMETICS.xp_per_tier} XP avant le prochain palier`}</span></div>
            <div className="pass-progress__track" role="progressbar" aria-label="Progression du palier" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${progress}%` }} /></div>
          </div>
          <div className="pass-rewards" aria-label="Récompenses du passe">{COSMETICS.tiers.map(reward => {
            const rewardSkin = reward.skin_id ? cosmetic(reward.skin_id) : null;
            const claimed = economy?.claimed_tiers.includes(reward.tier), locked = reward.tier > level;
            return <article className={`pass-reward${locked ? ' pass-reward--locked' : ''}${claimed ? ' pass-reward--claimed' : ''}`} key={reward.tier}>
              <button className="pass-reward__preview" onClick={() => rewardSkin && setSelected(rewardSkin.id)} aria-label={`Aperçu palier ${reward.tier} : ${rewardSkin?.name ?? `${reward.coins} crédits`}`} style={{ '--reward-accent': rewardSkin?.accent ?? '#ffd052' } as CSSProperties}>
                <span className="pass-reward__number">{String(reward.tier).padStart(2, '0')}</span>
                <span className={`reward-symbol${rewardSkin ? '' : ' reward-symbol--coin'}`} aria-hidden="true">{rewardSkin ? <CosmeticGlyph shape={rewardSkin.shape} /> : 'K'}</span>
                <b>{rewardSkin?.name ?? `${reward.coins} crédits`}</b><small>{rewardSkin ? rewardSkin.rarity : 'MONNAIE'}</small>
              </button>
              <button className="pass-reward__claim" disabled={!economy || busy || locked || claimed} onClick={() => void act({ action: 'claim', tier: reward.tier })} aria-label={`${claimed ? 'Récupéré' : locked ? 'Verrouillé' : 'Récupérer'} palier ${reward.tier}`}>
                {claimed ? '✓ Récupéré' : locked ? `${(reward.tier - 1) * COSMETICS.xp_per_tier} XP` : 'Récupérer'}
              </button>
            </article>;
          })}</div>
          <details className="pass-rules"><summary>Comment gagner des crédits et de l’XP ?</summary>
            <p>Chaque partie terminée rapporte 30 crédits et 120 XP. Chaque élimination ajoute 3 crédits et 20 XP (10 éliminations maximum). Une victoire ajoute 20 crédits et 80 XP.</p>
            <p>Il faut jouer au moins une minute avec deux comptes dans des équipes opposées, et réaliser une élimination ou subir une mort. Les salons et les départs immédiats ne rapportent rien. Plafond par jour UTC : 1 000 crédits et 6 000 XP. Les récompenses arrivent après la sauvegarde de la partie.</p>
            <p>150 crédits de bienvenue sont offerts à chaque compte. Les crédits servent uniquement aux tenues et n’ont aucune valeur en argent réel.</p>
          </details>
        </> : <div className="cosmetic-grid" aria-label={tab === 'shop' ? 'Tenues en boutique' : 'Collection de tenues'}>{COSMETICS.skins.filter(s => tab !== 'shop' || s.price !== null).map(s => {
          const has = economy?.owned_skins.includes(s.id), active = economy?.equipped_skin === s.id;
          return <button key={s.id} className={`cosmetic-card${selected === s.id ? ' cosmetic-card--selected' : ''}`} aria-pressed={selected === s.id} onClick={() => setSelected(s.id)} style={{ '--reward-accent': s.accent } as CSSProperties}>
            <small>{s.rarity}</small><span className="reward-symbol" aria-hidden="true"><CosmeticGlyph shape={s.shape} /></span><b>{s.name}</b>
            <span>{active ? '✓ Équipé' : has ? 'Dans ton casier' : s.id === 'scout' ? 'Tenue de départ' : s.price !== null ? `${s.price} crédits` : `Passe · palier ${COSMETICS.tiers.find(t => t.skin_id === s.id)?.tier}`}</span>
          </button>;
        })}</div>}
      </section>
      <aside className="cosmetic-showcase" aria-label={`Aperçu 3D : ${item.name}`}>
        <div className="cosmetic-showcase__light" aria-hidden="true" /><div className="cosmetic-showcase__label">MODÈLE ORIGINAL <span>3D</span></div>
        <LobbyPreview skin={skin} cosmeticId={item.id} />
        <div className="cosmetic-showcase__description"><small>{item.rarity} / TENUE</small><h2>{item.name}</h2><p>{item.description}</p>
          {equipped ? <button disabled>✓ Tenue équipée</button> : owned ? <button disabled={busy} onClick={() => void act({ action: 'equip', skin_id: item.id })}>Équiper {item.name}</button>
            : item.price !== null ? <button disabled={!economy || busy || economy.coins < item.price} onClick={() => void act({ action: 'buy', skin_id: item.id })}>Acheter {item.name} · {item.price} crédits</button>
              : tier && <button disabled={!economy || busy || tier.tier > level} onClick={() => void act({ action: 'claim', tier: tier.tier })}>{tier.tier <= level ? `Récupérer ${item.name}` : `Passe · palier ${tier.tier}`}</button>}
          {!owned && item.price !== null && economy && economy.coins < item.price && <small>Il te manque {item.price - economy.coins} crédits.</small>}
        </div>
      </aside>
    </div>
    <footer className="cosmetic-hub__footer">TENUES VISIBLES EN MULTIJOUEUR <span>APPARENCE UNIQUEMENT · AUCUN BONUS DE COMBAT</span></footer>
  </main>;
}
