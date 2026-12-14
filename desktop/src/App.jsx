import React, { useEffect, useMemo, useState } from 'react';
import { ZDropClient } from './api';
import { applyAppearance } from './themes';
import AuthView from './components/AuthView';
import ChatWorkspace from './components/ChatWorkspace';

export default function App() {
  const client = useMemo(() => new ZDropClient(), []);
  const [booting, setBooting] = useState(true);
  const [config, setConfig] = useState({
    serverUrl: 'https://memo.shawyoi.cn',
    localUrl: '',
    remoteUrl: 'https://memo.shawyoi.cn',
    clientSecret: '',
    token: '',
    deviceName: 'Windows Desktop',
    colorMode: 'light',
    theme: 'mint'
  });
  const [routeKind, setRouteKind] = useState('remote'); // 'local' | 'remote'
  const [colorMode, setColorMode] = useState('light');
  const [theme, setTheme] = useState('mint');
  const [me, setMe] = useState(null);
  const [mode, setMode] = useState('mini');
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);

  const resolveBestEndpoint = async ({ localUrl, remoteUrl, serverUrl, clientSecret }) => {
    client.updateConfig({ clientSecret });
    const cleanLocal = (localUrl || '').trim().replace(/\/+$/, '');
    const cleanRemote = (remoteUrl || serverUrl || '').trim().replace(/\/+$/, '');
    if (cleanLocal) {
      try {
        await client.probeHealth(cleanLocal, 1500);
        return { activeUrl: cleanLocal, kind: 'local' };
      } catch {
        // fallback to remote
      }
    }
    return { activeUrl: cleanRemote || cleanLocal, kind: cleanRemote ? 'remote' : 'local' };
  };

  useEffect(() => {
    let unsub = null;
    async function init() {
      const saved = (await window.zdrop?.getConfig()) || config;
      const applied = applyAppearance(
        saved.colorMode || localStorage.getItem('memobox_color_mode') || 'light',
        saved.theme || localStorage.getItem('memobox_theme') || 'mint'
      );
      setColorMode(applied.colorMode);
      setTheme(applied.theme);
      setMode(saved.mode || 'mini');
      setAlwaysOnTop(saved.alwaysOnTop !== false);

      const { activeUrl, kind } = await resolveBestEndpoint(saved);
      const merged = { ...saved, ...applied, serverUrl: activeUrl };
      setRouteKind(kind);
      setConfig(merged);
      client.updateConfig(merged);
      if (activeUrl && activeUrl !== saved.serverUrl) {
        await window.zdrop?.setConfig({ serverUrl: activeUrl });
      }

      if (merged.token && merged.serverUrl) {
        try {
          const profile = await client.getMe();
          setMe(profile);
        } catch {
          // token expired or server unreachable
        }
      }
      setBooting(false);

      if (window.zdrop?.onModeChanged) {
        unsub = window.zdrop.onModeChanged(({ mode: m, alwaysOnTop: pin }) => {
          if (m) setMode(m);
          if (pin !== undefined) setAlwaysOnTop(pin);
        });
      }
    }
    init();
    return () => {
      if (unsub) unsub();
    };
  }, []);

  const handleUpdateRoutes = async ({ localUrl, remoteUrl }) => {
    const nextLocal = (localUrl || '').trim().replace(/\/+$/, '');
    const nextRemote = (remoteUrl || '').trim().replace(/\/+$/, '');
    const { activeUrl, kind } = await resolveBestEndpoint({
      localUrl: nextLocal,
      remoteUrl: nextRemote,
      serverUrl: config.serverUrl,
      clientSecret: config.clientSecret
    });
    const nextCfg = { ...config, localUrl: nextLocal, remoteUrl: nextRemote, serverUrl: activeUrl };
    setConfig(nextCfg);
    setRouteKind(kind);
    client.updateConfig(nextCfg);
    await window.zdrop?.setConfig({ localUrl: nextLocal, remoteUrl: nextRemote, serverUrl: activeUrl });
    return { activeUrl, kind };
  };

  const handleChangeAppearance = async (nextColorMode, nextTheme) => {
    const applied = applyAppearance(nextColorMode ?? colorMode, nextTheme ?? theme);
    setColorMode(applied.colorMode);
    setTheme(applied.theme);
    localStorage.setItem('memobox_color_mode', applied.colorMode);
    localStorage.setItem('memobox_theme', applied.theme);
    setConfig((prev) => ({ ...prev, ...applied }));
    await window.zdrop?.setConfig(applied);
  };

  const handleAuthenticated = async (authData) => {
    client.updateConfig(authData);
    setConfig((prev) => ({ ...prev, ...authData }));
    try {
      const profile = await client.getMe();
      setMe(profile);
    } catch {
      setMe({ user: authData.user, device: authData.device });
    }
  };

  const handleSetMode = async (nextMode) => {
    setMode(nextMode);
    await window.zdrop?.setWindowMode(nextMode);
  };

  const handleTogglePin = async () => {
    const next = !alwaysOnTop;
    setAlwaysOnTop(next);
    await window.zdrop?.setAlwaysOnTop(next);
  };

  const handleLogout = async () => {
    setMe(null);
    client.updateConfig({ token: '' });
    await window.zdrop?.setConfig({ ...config, token: '' });
    if (mode !== 'mini') {
      await handleSetMode('mini');
    }
  };

  if (booting) {
    return (
      <div className="w-full h-full p-2">
        <div className="ag-win rounded-2xl w-full h-full flex items-center justify-center text-xs text-muted">
          正在启动 拾光盒 · MemoBox...
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <AuthView
        client={client}
        initialConfig={config}
        colorMode={colorMode}
        theme={theme}
        onChangeColorMode={(m) => handleChangeAppearance(m, theme)}
        onChangeTheme={(t) => handleChangeAppearance(colorMode, t)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <ChatWorkspace
      client={client}
      me={me}
      mode={mode}
      colorMode={colorMode}
      theme={theme}
      alwaysOnTop={alwaysOnTop}
      connectionConfig={config}
      routeKind={routeKind}
      onUpdateRoutes={handleUpdateRoutes}
      onToggleColorMode={() => handleChangeAppearance(colorMode === 'light' ? 'dark' : 'light', theme)}
      onChangeColorMode={(m) => handleChangeAppearance(m, theme)}
      onChangeTheme={(t) => handleChangeAppearance(colorMode, t)}
      onSetMode={handleSetMode}
      onToggleAlwaysOnTop={handleTogglePin}
      onLogout={handleLogout}
      onProfileUpdated={(updatedUser) => setMe((prev) => ({ ...prev, user: updatedUser }))}
    />
  );
}
