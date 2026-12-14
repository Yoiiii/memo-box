import React, { useEffect, useMemo, useState } from 'react';
import { Preferences } from '@capacitor/preferences';
import { MemoBoxClient } from './api';
import { applyAppearance } from './themes';
import MobileAuth from './components/MobileAuth';
import MobileChat from './components/MobileChat';

const STORE_KEY = 'memobox_mobile_config';

export default function App() {
  const client = useMemo(() => new MemoBoxClient(), []);
  const [booting, setBooting] = useState(true);
  const [config, setConfig] = useState({
    serverUrl: 'https://memo.shawyoi.cn',
    localUrl: '',
    remoteUrl: 'https://memo.shawyoi.cn',
    clientSecret: '',
    token: '',
    colorMode: 'light',
    theme: 'mint'
  });
  const [routeKind, setRouteKind] = useState('remote');
  const [colorMode, setColorMode] = useState('light');
  const [theme, setTheme] = useState('mint');
  const [me, setMe] = useState(null);

  const persist = async (next) => {
    setConfig(next);
    try {
      await Preferences.set({ key: STORE_KEY, value: JSON.stringify(next) });
    } catch {
      localStorage.setItem(STORE_KEY, JSON.stringify(next));
    }
  };

  const resolveBest = async (cfg) => {
    client.updateConfig({ clientSecret: cfg.clientSecret, token: cfg.token });
    if (cfg.localUrl) {
      try {
        await client.probeHealth(cfg.localUrl, 1500);
        return { activeUrl: cfg.localUrl, kind: 'local' };
      } catch {
        // fallback
      }
    }
    return { activeUrl: cfg.remoteUrl || cfg.serverUrl, kind: 'remote' };
  };

  useEffect(() => {
    async function init() {
      let saved = config;
      try {
        const { value } = await Preferences.get({ key: STORE_KEY });
        if (value) saved = { ...saved, ...JSON.parse(value) };
      } catch {
        const ls = localStorage.getItem(STORE_KEY);
        if (ls) saved = { ...saved, ...JSON.parse(ls) };
      }

      const applied = applyAppearance(saved.colorMode, saved.theme);
      setColorMode(applied.colorMode);
      setTheme(applied.theme);

      const { activeUrl, kind } = await resolveBest(saved);
      const merged = { ...saved, ...applied, serverUrl: activeUrl };
      setRouteKind(kind);
      setConfig(merged);
      client.updateConfig(merged);

      if (merged.token && merged.serverUrl) {
        try {
          const profile = await client.getMe();
          setMe(profile);
        } catch {
          // need login
        }
      }
      setBooting(false);
    }
    init();
  }, []);

  const handleAppearance = async (nextMode, nextTheme) => {
    const applied = applyAppearance(nextMode ?? colorMode, nextTheme ?? theme);
    setColorMode(applied.colorMode);
    setTheme(applied.theme);
    await persist({ ...config, ...applied });
  };

  const handleUpdateRoutes = async ({ localUrl, remoteUrl }) => {
    const nextLocal = (localUrl || '').trim().replace(/\/+$/, '');
    const nextRemote = (remoteUrl || '').trim().replace(/\/+$/, '');
    const { activeUrl, kind } = await resolveBest({ ...config, localUrl: nextLocal, remoteUrl: nextRemote });
    const nextCfg = { ...config, localUrl: nextLocal, remoteUrl: nextRemote, serverUrl: activeUrl };
    setRouteKind(kind);
    client.updateConfig(nextCfg);
    await persist(nextCfg);
    return { activeUrl, kind };
  };

  const handleAuthenticated = async (auth) => {
    const nextCfg = { ...config, ...auth };
    setRouteKind(auth.routeKind || 'remote');
    client.updateConfig(nextCfg);
    await persist(nextCfg);
    try {
      const profile = await client.getMe();
      setMe(profile);
    } catch {
      setMe({ user: auth.user, device: auth.device });
    }
  };

  const handleLogout = async () => {
    setMe(null);
    client.updateConfig({ token: '' });
    await persist({ ...config, token: '' });
  };

  if (booting) {
    return <div className="w-full h-full flex items-center justify-center text-xs text-muted">正在启动 拾光盒...</div>;
  }

  if (!me) {
    return <MobileAuth client={client} initialConfig={config} onAuthenticated={handleAuthenticated} />;
  }

  return (
    <MobileChat
      client={client}
      me={me}
      config={config}
      routeKind={routeKind}
      colorMode={colorMode}
      theme={theme}
      onChangeColorMode={(m) => handleAppearance(m, theme)}
      onChangeTheme={(t) => handleAppearance(colorMode, t)}
      onUpdateRoutes={handleUpdateRoutes}
      onProfileUpdated={(updatedUser) => setMe((prev) => ({ ...prev, user: updatedUser }))}
      onLogout={handleLogout}
    />
  );
}
