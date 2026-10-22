import { useEffect, useState } from 'react';
import { LoginScreen } from '../features/LoginScreen';
import { MultiplayerScreen } from '../features/MultiplayerScreen';
import { SettingsScreen } from '../features/SettingsScreen';
import { loadSkin, saveSkin, type Skin } from '../shared/profile';
import { loadSettings, saveSettings, type Settings } from '../shared/settings';
import { AccountError, signOut, type SignedIn } from '../shared/accounts';
import { readAccountSession, restoreAccountSession, saveAccountSession } from '../shared/accountSession';
import { AccountScreen } from '../features/AccountScreen';
import { BattlePassScreen, type CosmeticTab } from '../features/BattlePassScreen';
import { AdminScreen } from '../features/AdminScreen';
import { defaultServerUrl } from '../game/network/NetClient';
import { OperatorScreen } from '../features/OperatorScreen';

type Screen = 'login' | 'menu' | 'settings' | 'account' | 'cosmetics' | 'control';

/** /admin : page réservée à l'équipe, sans aucun lien depuis le jeu. Le serveur ne la sert qu'à travers le tunnel SSH. */
const isAdminPage = (): boolean => location.pathname.replace(/\/+$/, '') === '/admin';

export function App() {
  return isAdminPage() ? <AdminPage /> : <GameApp />;
}

function AdminPage() {
  useEffect(() => { document.title = 'Administration'; }, []);
  return <AdminScreen server={import.meta.env.PROD ? location.origin : defaultServerUrl()} onBack={() => location.assign('/')} />;
}

function GameApp() {
  const [screen, setScreen] = useState<Screen>('login');
  const [pseudo, setPseudo] = useState('');
  const [account, setAccount] = useState<SignedIn | null>(null);
  const [savedSession] = useState(readAccountSession);
  const [restoring, setRestoring] = useState(savedSession !== null);
  const [message, setMessage] = useState('');
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [skin, setSkin] = useState<Skin | null>(loadSkin);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [cosmeticTab, setCosmeticTab] = useState<CosmeticTab>('pass');

  useEffect(() => {
    if (!savedSession) return;
    let active = true;
    void restoreAccountSession(savedSession).then((restored) => {
      if (!active) return;
      saveAccountSession(restored);
      setAccount(restored);
      setPseudo(restored.profile.display_name);
      setScreen('menu');
    }).catch((error: unknown) => {
      if (!active) return;
      if (error instanceof AccountError && error.code === 'unauthorized') saveAccountSession(null);
      setMessage(error instanceof Error ? error.message : 'Reconnexion impossible. Actualise la page pour réessayer.');
    }).finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, [savedSession]);

  useEffect(() => {
    document.documentElement.dataset.style = settings.renderStyle;
  }, [settings.renderStyle]);

  const updateSettings = (next: Settings) => {
    setSettings(next);
    saveSettings(next);
  };
  const signedOut = (notice: string) => { saveAccountSession(null); setAccount(null); setPseudo(''); setMessage(notice); setScreen('login'); };
  const logout = async () => {
    if (logoutBusy) return;
    setLogoutBusy(true);
    try { if (account) await signOut(account); signedOut(''); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Déconnexion impossible.'); }
    finally { setLogoutBusy(false); }
  };
  useEffect(() => {
    if (!account) return;
    const id = window.setTimeout(() => signedOut('Ta session a expiré. Reconnecte-toi.'), Math.max(0,Date.parse(account.expires_at)-Date.now()));
    return () => window.clearTimeout(id);
  }, [account?.access_token, account?.expires_at]);

  if (restoring) return <main className="menu menu--auth"><p role="status">Reconnexion en cours…</p></main>;

  switch (screen) {
    case 'control':
      if(account?.profile.is_admin) return <OperatorScreen account={account} settings={settings} onBack={()=>setScreen('menu')} onSignedOut={signedOut}/>;
      return <LoginScreen message="Connecte-toi avec un compte administrateur." onLogin={(name,_skin,next)=>{saveAccountSession(next??null);setAccount(next??null);setPseudo(name);setScreen('menu')}}/>;
    case 'cosmetics':
      if (account) return <BattlePassScreen account={account} skin={skin} initialTab={cosmeticTab} onBack={() => setScreen('menu')} />;
      return <LoginScreen onLogin={(name, _skin, next) => { saveAccountSession(next ?? null); setAccount(next ?? null); setPseudo(name); setScreen('menu'); }} />;
    case 'login':
      return (
        <LoginScreen
          message={message}
          onLogin={(name, newSkin, account) => {
            saveAccountSession(account ?? null); setAccount(account ?? null); setMessage('');
            if (newSkin !== undefined) {
              setSkin(newSkin);
              saveSkin(newSkin);
            }
            setPseudo(name);
            setScreen('menu');
          }}
        />
      );
    case 'account':
      if (account) return <AccountScreen account={account} onProfile={(profile) => { setAccount({...account,profile}); setPseudo(profile.display_name); }} onSignedOut={signedOut} onBack={() => setScreen('menu')} />;
      return <LoginScreen message={message} onLogin={(name, _skin, account) => { saveAccountSession(account ?? null); setAccount(account ?? null); setPseudo(name); setScreen('menu'); }} />;
    case 'settings':
      return <SettingsScreen settings={settings} onChange={updateSettings} onBack={() => setScreen('menu')} />;
    default:
      return <MultiplayerScreen settings={settings} pseudo={pseudo} account={account} skin={skin} message={message}
        onAdmin={account?.profile.is_admin ? ()=>setScreen('control') : undefined}
        onCosmetics={account ? tab => { setCosmeticTab(tab); setScreen('cosmetics'); } : undefined}
        logoutBusy={logoutBusy} onAccount={account ? () => setScreen('account') : undefined}
        onLogout={() => void logout()} onSettings={() => setScreen('settings')} />;
  }
}
