import { useState } from 'react';
import type { SignedIn } from '../shared/accounts';
import { practiceAction, type PracticeAction } from '../shared/control';
import { COSMETICS } from '../shared/cosmetics';

export function PracticeTools({account,matchId,locked,onResume,onLeave}:{account:SignedIn;matchId:string;locked:boolean;onResume():void;onLeave():void}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[god,setGod]=useState(false),[spawn,setSpawn]=useState(0),[skin,setSkin]=useState('scout');
  const act=async(action:PracticeAction)=>{
    if(busy)return;setBusy(true);setError('');
    try{await practiceAction(account,matchId,action);if(action.action==='invulnerable')setGod(action.enabled)}catch(error){setError(error instanceof Error?error.message:'Outil indisponible.')}finally{setBusy(false)}
  };
  return <aside className={`practice-tools${locked?' practice-tools--locked':''}`} aria-label="Outils de test admin">
    <header><b>TEST ADMIN</b><span>{locked?'Échap pour les outils':'Salon privé · aucun gain'}</span></header>
    {!locked&&<><p role="alert">{error}</p><div className="practice-tools__buttons"><button disabled={busy} onClick={()=>void act({action:'refill'})}>Recharger les munitions</button><button disabled={busy} onClick={()=>void act({action:'respawn'})}>Réapparaître</button></div>
      <label><input type="checkbox" checked={god} disabled={busy} onChange={event=>void act({action:'invulnerable',enabled:event.target.checked})}/>Invulnérabilité</label>
      <button disabled={busy||god} onClick={()=>void act({action:'damage',amount:75})}>Simuler 75 dégâts</button>
      <label>Point d’apparition<select aria-label="Point d’apparition" value={spawn} onChange={e=>setSpawn(Number(e.target.value))}>{Array.from({length:24},(_,i)=><option key={i} value={i}>Point {i+1}</option>)}</select></label><button disabled={busy} onClick={()=>void act({action:'teleport',spawn_index:spawn})}>Se téléporter</button>
      <label>Tenue du test<select aria-label="Tenue du test" value={skin} onChange={e=>setSkin(e.target.value)}>{COSMETICS.skins.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><button disabled={busy} onClick={()=>void act({action:'skin',skin_id:skin})}>Appliquer la tenue au test</button>
      <footer><button className="practice-tools__resume" onClick={onResume}>Reprendre la carte</button><button onClick={onLeave}>Retour au dashboard</button></footer>
    </>}
  </aside>;
}
