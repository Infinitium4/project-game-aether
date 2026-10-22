import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AccountError, type SignedIn } from '../shared/accounts';
import type { Settings } from '../shared/settings';
import { ARENAS, MODES } from '../shared/lobby';
import { COSMETICS } from '../shared/cosmetics';
import { controlAccounts, controlAudit, controlChange, controlClose, controlCreate, controlOverview, controlRooms, createPractice, type AuditEvent, type ControlOverview, type ManagedAccount } from '../shared/control';
import { NetClient } from '../game/network/NetClient';
import type { MatchInfo, Snapshot, ArenaMap, PlayableMode } from '../game/network/protocol';
import { NetGameScreen } from './MultiplayerScreen';
import type { Session } from './Matchmaking';

type Tab='overview'|'accounts'|'rooms'|'practice'|'audit';
const TABS: [Tab,string][]=[['overview','Vue générale'],['accounts','Joueurs'],['rooms','Salons'],['practice','Laboratoire'],['audit','Journal']];
export function OperatorScreen({account,settings,onBack,onSignedOut}:{account:SignedIn;settings:Settings;onBack():void;onSignedOut(message:string):void}) {
  const [tab,setTab]=useState<Tab>('overview');
  const [overview,setOverview]=useState<ControlOverview|null>(null),[rooms,setRooms]=useState<MatchInfo[]>([]);
  const [accounts,setAccounts]=useState<ManagedAccount[]>([]),[total,setTotal]=useState(0),[query,setQuery]=useState(''),[offset,setOffset]=useState(0);
  const [events,setEvents]=useState<AuditEvent[]>([]),[editing,setEditing]=useState<ManagedAccount|null>(null),[creating,setCreating]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [mapId,setMapId]=useState<ArenaMap>(ARENAS[0]!.id),[mode,setMode]=useState<PlayableMode>(MODES[0]!.id),[session,setSession]=useState<Session|null>(null);
  const clientRef=useRef<NetClient|null>(null),roomRef=useRef<string|null>(null),active=useRef(true);
  const fail=useCallback((error:unknown)=>{
    if(error instanceof AccountError && error.code==='unauthorized') { onSignedOut('Session administrateur expirée. Reconnecte-toi.');return; }
    setError(error instanceof Error?error.message:'Opération impossible.');
  },[onSignedOut]);
  const refresh=useCallback(async()=>{
    const [overview,list]=await Promise.all([controlOverview(account),controlRooms(account)]);
    if(active.current){setOverview(overview);setRooms(list.rooms);}
  },[account]);
  useEffect(()=>{
    active.current=true;let inFlight=false;
    const poll=async()=>{if(document.hidden||inFlight)return;inFlight=true;try{await refresh()}catch(error){if(active.current)fail(error)}finally{inFlight=false}};
    void poll();const timer=window.setInterval(()=>void poll(),15000);
    return ()=>{active.current=false;window.clearInterval(timer)};
  },[refresh]);
  useEffect(()=>()=>{clientRef.current?.leave();if(roomRef.current)void controlClose(account,roomRef.current).catch(()=>{})},[account]);
  const loadAccounts=useCallback(async()=>{const list=await controlAccounts(account,query,offset);if(active.current){setAccounts(list.accounts);setTotal(list.total)}},[account,query,offset]);
  useEffect(()=>{if(tab!=='accounts')return;let cancelled=false;const timer=window.setTimeout(()=>void controlAccounts(account,query,offset).then(list=>{if(!cancelled){setAccounts(list.accounts);setTotal(list.total)}}).catch(fail),250);return()=>{cancelled=true;window.clearTimeout(timer)}},[tab,query,offset,account]);
  useEffect(()=>{if(tab==='audit')void controlAudit(account).then(list=>setEvents(list.events)).catch(fail)},[tab,account]);
  const work=async(task:()=>Promise<void>,message:string)=>{
    if(busy)return;setBusy(true);setError('');setNotice('');
    try{await task();await refresh();if(tab==='accounts')await loadAccounts();setNotice(message)}catch(error){fail(error)}finally{setBusy(false)}
  };
  const launch=async()=>{
    if(busy)return;setBusy(true);setError('');setNotice('');
    try{
      const room=await createPractice(account,{name:`Test admin · ${ARENAS.find(a=>a.id===mapId)!.label}`.slice(0,48),mode,map_id:mapId,squad_size:1,team_count:2});
      roomRef.current=room.match_id;
      const client=new NetClient(account.serverUrl,account.access_token);clientRef.current=client;
      await client.join(room.match_id,account.profile.display_name);
      const initial=await new Promise<Snapshot>((resolve,reject)=>{
        let offs:(()=>void)[]=[];
        const stop=()=>{window.clearTimeout(timer);offs.forEach(off=>off())};
        const timer=window.setTimeout(()=>{stop();reject(new Error('Le lancement du test n’a pas été confirmé.'))},8000);
        offs=[client.onSnapshot(snapshot=>{if(snapshot.game.phase==='running'){stop();resolve(snapshot)}}),client.onError((_code,message)=>{stop();reject(new Error(message))}),client.onClose(message=>{stop();reject(new Error(message))})];
        client.startMatch();
      });
      if(active.current)setSession({client,initial});else client.leave();
    }catch(error){clientRef.current?.close();if(roomRef.current)await controlClose(account,roomRef.current).catch(()=>{});roomRef.current=null;fail(error)}finally{setBusy(false)}
  };
  if(session)return <NetGameScreen settings={settings} session={session} account={account} onQuit={()=>{
    session.client.leave();clientRef.current=null;const id=roomRef.current;roomRef.current=null;setSession(null);if(id)void controlClose(account,id).catch(()=>{});void refresh().catch(fail);
  }}/>;
  return <main className="control-room">
    <aside className="control-room__sidebar"><div className="control-room__brand">KC<span>CONTROL</span><small>ADMINISTRATION</small></div>
      <nav aria-label="Administration">{TABS.map(([id,label])=><button key={id} aria-current={tab===id?'page':undefined} disabled={busy} onClick={()=>{setTab(id);setError('');setNotice('')}}>{label}</button>)}</nav>
      <div className="control-room__identity"><b>@{account.profile.username}</b><small>Administrateur</small><button onClick={onBack} disabled={busy}>← Retour au jeu</button></div>
    </aside>
    <div className="control-room__main"><header className="control-room__header"><div><span className="control-room__eyebrow">ESPACE ÉQUIPE</span><h1>{TABS.find(([id])=>id===tab)![1]}</h1></div><button className="control-button" disabled={busy} onClick={()=>void work(async()=>{if(tab==='audit')setEvents((await controlAudit(account)).events)},'Données actualisées.')}>Actualiser</button></header>
      <p className="control-room__error" role="alert">{error}</p><p className="control-room__notice" role="status">{notice|| (busy?'Opération en cours…':'')}</p>
      {tab==='overview'&&<><div className="control-tiles">{([
        ['Joueurs',overview?.accounts],['Sessions actives',overview?.active_sessions],['Salons publics',overview?.live_matches],['Tests privés',overview?.practice_matches],['Parties enregistrées',overview?.matches_played],['Nouveaux / 24 h',overview?.new_accounts_24h],
      ] as const).map(([label,value])=><article key={label}><span>{label}</span><b>{value??'…'}</b></article>)}</div>
        <div className="control-columns"><section className="control-panel"><h2>Serveur de jeu</h2><dl className="control-facts"><dt>Base de données</dt><dd>{overview?.database_ready?'● Disponible':'Vérification…'}</dd><dt>Simulation</dt><dd>{overview?.tick_hz??'…'} Hz</dd><dt>État réseau</dt><dd>{overview?.snapshot_hz??'…'} snapshots / s</dd><dt>Connexions</dt><dd>{overview?.active_connections??'…'} / {overview?.connection_limit??'…'}</dd></dl></section>
        <section className="control-panel control-panel--feature"><small>TESTER LE JEU</small><h2>Une carte. Toi seul.</h2><p>Parcours les quatre terrains, choisis un mode et utilise les outils réservés aux admins.</p><button className="control-button control-button--primary" onClick={()=>setTab('practice')}>Ouvrir le laboratoire</button></section></div>
        <section className="control-panel"><h2>Passe et cosmétiques</h2><p>{overview?.catalog.season} · {overview?.catalog.tiers.length??12} paliers · {overview?.catalog.skins.length??7} tenues</p><div className="control-skins">{COSMETICS.skins.map(s=><span key={s.id} style={{borderColor:s.accent,color:s.accent}}>{s.name}</span>)}</div><p>Les ajustements de crédits, d’XP et les attributions de tenues se font depuis la fiche d’un joueur et sont inscrits au journal.</p></section></>}
      {tab==='accounts'&&<><div className="control-toolbar"><label>Rechercher un joueur<input value={query} maxLength={40} onChange={event=>{setQuery(event.target.value);setOffset(0)}} placeholder="Identifiant ou pseudo"/></label><button className="control-button control-button--primary" disabled={busy} onClick={()=>setCreating(true)}>Créer un compte</button></div>
        <div className="control-table-wrap"><table className="control-table"><thead><tr><th>Joueur</th><th>Accès</th><th>Crédits / XP</th><th>Sessions</th><th>Parties</th><th/></tr></thead><tbody>{accounts.map(user=><tr key={user.user_id}><td><b>{user.display_name}</b><small>@{user.username}</small></td><td><span className={`control-tag${user.disabled?' control-tag--disabled':''}`}>{user.disabled?'Suspendu':user.role==='admin'?'Admin':'Joueur'}</span></td><td>{user.coins.toLocaleString('fr-FR')} K<small>{user.xp.toLocaleString('fr-FR')} XP</small></td><td>{user.active_sessions}</td><td>{user.matches}</td><td><button className="control-button" disabled={busy} onClick={()=>setEditing(user)} aria-label={`Gérer ${user.username}`}>Gérer</button></td></tr>)}</tbody></table></div>
        <div className="control-pagination"><span>{total} compte{total>1?'s':''}</span><button className="control-button" disabled={offset===0} onClick={()=>setOffset(offset-50)}>Précédent</button><button className="control-button" disabled={offset+50>=total} onClick={()=>setOffset(offset+50)}>Suivant</button></div></>}
      {tab==='rooms'&&<section className="control-panel"><h2>Salons ouverts ({rooms.length})</h2><div className="control-room-list">{rooms.map(room=><article key={room.match_id}><div><b>{room.name}</b><small>{ARENAS.find(a=>a.id===room.map_id)?.label} · {MODES.find(m=>m.id===room.mode)?.label} · {room.player_count} joueur(s)</small></div><span className="control-tag">{room.practice?'Test privé':room.status}</span><button className="control-button control-button--danger" disabled={busy} onClick={()=>{if(window.confirm(`Fermer « ${room.name} » et déconnecter ses joueurs ?`))void work(()=>controlClose(account,room.match_id),'Salon fermé.')}}>Fermer le salon</button></article>)}{!rooms.length&&<p>Aucun salon ouvert pour le moment.</p>}</div></section>}
      {tab==='practice'&&<div className="control-columns"><section className="control-panel"><h2>Choisis ton terrain</h2><div className="control-map-grid">{ARENAS.map(map=><button key={map.id} aria-pressed={mapId===map.id} disabled={busy} onClick={()=>setMapId(map.id)}><small>{map.tag}</small><b>{map.label}</b><span>{map.description}</span></button>)}</div><label className="control-field">Mode du test<select aria-label="Mode du test" value={mode} disabled={busy} onChange={event=>setMode(event.target.value as typeof mode)}>{MODES.map(mode=><option key={mode.id} value={mode.id}>{mode.label}</option>)}</select></label><button className="control-button control-button--primary" disabled={busy} onClick={()=>void launch()}>{busy?'Ouverture du test…':'Tester seul cette carte'}</button></section>
        <section className="control-panel control-panel--feature"><small>LABORATOIRE PRIVÉ</small><h2>Teste à ton rythme.</h2><p>Un salon réservé à ton compte, un départ immédiat et aucune fin automatique par forfait.</p><ul><li>24 points de téléportation par carte</li><li>Réapparition et recharge instantanées</li><li>Invulnérabilité et simulation de dégâts</li><li>Changement de tenue pour le test</li></ul><p>Les tests n’ajoutent ni statistiques, ni XP, ni crédits. Les joueurs ordinaires lancent leurs parties à plusieurs, dans des équipes opposées.</p></section></div>}
      {tab==='audit'&&<section className="control-panel"><h2>Dernières opérations</h2><div className="control-audit">{events.map(event=><article key={event.operation_id}><time>{new Date(event.created_at).toLocaleString('fr-FR')}</time><div><b>{event.action.replaceAll('_',' ')}{event.target&&` · @${event.target}`}</b><p>{event.reason}</p><small>Par @{event.actor??'compte supprimé'}</small><details><summary>Détails</summary><pre>{JSON.stringify(event.details,null,2)}</pre></details></div></article>)}</div></section>}
    </div>
    {editing&&<AccountEditor error={error} user={editing} self={editing.user_id===account.profile.user_id} busy={busy} onClose={()=>setEditing(null)} onSave={async data=>{await work(async()=>{await controlChange(account,editing.user_id,data);setEditing(null)},'Compte mis à jour.')}}/>}
    {creating&&<CreateAccount error={error} busy={busy} onClose={()=>setCreating(false)} onSave={async data=>{await work(async()=>{await controlCreate(account,data);setCreating(false)},'Compte créé.')}}/>}
  </main>;
}

function AccountEditor({user,self,busy,error,onClose,onSave}:{user:ManagedAccount;self:boolean;busy:boolean;error:string;onClose():void;onSave(data:Parameters<typeof controlChange>[2]):Promise<void>}) {
  const [form,setForm]=useState({display_name:user.display_name,role:user.role,disabled:user.disabled,password:'',credits_delta:0,xp_delta:0,grant_skin:'',revoke_sessions:false,reason:''});
  const id=useRef(crypto.randomUUID());
  const change=(patch:Partial<typeof form>)=>{id.current=crypto.randomUUID();setForm({...form,...patch})};
  const save=(event:FormEvent)=>{event.preventDefault();void onSave({...form,operation_id:id.current,password:form.password||undefined,grant_skin:form.grant_skin||undefined})};
  return <div className="control-modal" role="dialog" aria-modal="true" aria-label={`Gérer ${user.username}`}><form className="control-panel" onSubmit={save}><header><h2>@{user.username}</h2><button type="button" disabled={busy} onClick={onClose} aria-label="Fermer la fiche">×</button></header>
    <p className="control-room__error" role="alert">{error}</p><p>{user.coins} crédits · {user.xp} XP · {user.matches} parties</p>
    <label className="control-field">Pseudo<input required maxLength={24} value={form.display_name} onChange={e=>change({display_name:e.target.value})}/></label>
    <div className="control-columns"><label className="control-field">Rôle<select aria-label="Rôle" value={form.role} disabled={self} onChange={e=>change({role:e.target.value as typeof form.role})}><option value="user">Joueur</option><option value="admin">Administrateur</option></select></label><label className="control-check"><input type="checkbox" checked={form.disabled} disabled={self} onChange={e=>change({disabled:e.target.checked})}/>Suspendre l’accès</label></div>
    <div className="control-columns"><label className="control-field">Ajustement crédits<input type="number" min={-10000} max={10000} step={1} value={form.credits_delta} onChange={e=>change({credits_delta:Number(e.target.value)})}/></label><label className="control-field">Ajustement XP<input type="number" min={-6000} max={6000} step={1} value={form.xp_delta} onChange={e=>change({xp_delta:Number(e.target.value)})}/></label></div>
    <label className="control-field">Attribuer une tenue<select aria-label="Attribuer une tenue" value={form.grant_skin} onChange={e=>change({grant_skin:e.target.value})}><option value="">Aucune attribution</option>{COSMETICS.skins.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <label className="control-field">Nouveau mot de passe (facultatif)<input type="password" minLength={12} maxLength={128} autoComplete="new-password" value={form.password} onChange={e=>change({password:e.target.value})}/></label>
    <label className="control-check"><input type="checkbox" checked={form.revoke_sessions} onChange={e=>change({revoke_sessions:e.target.checked})}/>Déconnecter toutes les sessions</label>
    <label className="control-field">Motif de l’opération<input required minLength={3} maxLength={160} value={form.reason} onChange={e=>change({reason:e.target.value})}/></label>
    <footer><button type="button" className="control-button" disabled={busy} onClick={onClose}>Annuler</button><button className="control-button control-button--primary" disabled={busy}>Enregistrer les modifications</button></footer>
  </form></div>;
}
function CreateAccount({busy,error,onClose,onSave}:{busy:boolean;error:string;onClose():void;onSave(data:Parameters<typeof controlCreate>[1]):Promise<void>}) {
  const [form,setForm]=useState({username:'',display_name:'',password:'',role:'user' as 'user'|'admin',reason:''});const id=useRef(crypto.randomUUID());
  const change=(patch:Partial<typeof form>)=>{id.current=crypto.randomUUID();setForm({...form,...patch})};
  return <div className="control-modal" role="dialog" aria-modal="true" aria-label="Créer un compte"><form className="control-panel" onSubmit={event=>{event.preventDefault();void onSave({...form,operation_id:id.current})}}><header><h2>Créer un compte</h2><button type="button" disabled={busy} onClick={onClose} aria-label="Fermer la création">×</button></header>
    <p className="control-room__error" role="alert">{error}</p><label className="control-field">Identifiant du nouveau compte<input required minLength={3} maxLength={24} pattern="[A-Za-z0-9_]+" value={form.username} onChange={e=>change({username:e.target.value})}/></label>
    <label className="control-field">Pseudo du nouveau compte<input required maxLength={24} value={form.display_name} onChange={e=>change({display_name:e.target.value})}/></label>
    <label className="control-field">Mot de passe du nouveau compte<input type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={form.password} onChange={e=>change({password:e.target.value})}/></label>
    <label className="control-field">Rôle du nouveau compte<select aria-label="Rôle du nouveau compte" value={form.role} onChange={e=>change({role:e.target.value as typeof form.role})}><option value="user">Joueur</option><option value="admin">Administrateur</option></select></label>
    <label className="control-field">Motif de création<input required minLength={3} maxLength={160} value={form.reason} onChange={e=>change({reason:e.target.value})}/></label>
    <footer><button type="button" className="control-button" disabled={busy} onClick={onClose}>Annuler</button><button className="control-button control-button--primary" disabled={busy}>Créer le compte</button></footer>
  </form></div>;
}
