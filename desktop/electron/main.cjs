const { app, BrowserWindow, ipcMain, Tray, Menu, globalShortcut, screen, session, shell, nativeImage, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

// 单实例锁，避免重复打开多个托盘图标
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;
let tray = null;
let isQuitting = false;
let currentMode = 'mini'; // 'mini' | 'orb' | 'full'
let isAlwaysOnTop = true;

let connectionConfig = {
  serverUrl: 'https://memo.shawyoi.cn',
  localUrl: '',
  remoteUrl: 'https://memo.shawyoi.cn',
  clientSecret: '',
  token: '',
  deviceName: `${os.hostname()} (Windows)`,
  colorMode: 'light',
  theme: 'mint'
};

const CONFIG_PATH = path.join(app.getPath('userData'), 'zdrop-client-config.json');

function loadPersistedConfig() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const decode = (val, encrypted) => {
      if (!val) return '';
      if (encrypted && safeStorage.isEncryptionAvailable()) {
        try {
          return safeStorage.decryptString(Buffer.from(val, 'base64'));
        } catch {
          return '';
        }
      }
      return val;
    };
    connectionConfig = {
      serverUrl: raw.serverUrl || raw.remoteUrl || 'http://127.0.0.1:8787',
      localUrl: raw.localUrl || '',
      remoteUrl: raw.remoteUrl || raw.serverUrl || '',
      clientSecret: decode(raw.clientSecret, raw.encrypted),
      token: decode(raw.token, raw.encrypted),
      deviceName: raw.deviceName || `${os.hostname()} (Windows)`,
      colorMode: raw.colorMode === 'dark' ? 'dark' : 'light',
      theme: raw.theme || 'mint'
    };
  } catch {
    // ignore corrupt config
  }
}

function savePersistedConfig(next) {
  connectionConfig = {
    serverUrl: (next.serverUrl ?? connectionConfig.serverUrl ?? '').trim().replace(/\/+$/, ''),
    localUrl: (next.localUrl ?? connectionConfig.localUrl ?? '').trim().replace(/\/+$/, ''),
    remoteUrl: (next.remoteUrl ?? connectionConfig.remoteUrl ?? '').trim().replace(/\/+$/, ''),
    clientSecret: next.clientSecret ?? connectionConfig.clientSecret,
    token: next.token ?? connectionConfig.token,
    deviceName: next.deviceName || connectionConfig.deviceName || `${os.hostname()} (Windows)`,
    colorMode: next.colorMode || connectionConfig.colorMode || 'light',
    theme: next.theme || connectionConfig.theme || 'mint'
  };

  try {
    const canEncrypt = safeStorage.isEncryptionAvailable();
    const encode = (val) => {
      if (!val) return '';
      if (canEncrypt) return safeStorage.encryptString(val).toString('base64');
      return val;
    };
    const payload = {
      encrypted: canEncrypt,
      serverUrl: connectionConfig.serverUrl,
      localUrl: connectionConfig.localUrl,
      remoteUrl: connectionConfig.remoteUrl,
      clientSecret: encode(connectionConfig.clientSecret),
      token: encode(connectionConfig.token),
      deviceName: connectionConfig.deviceName,
      colorMode: connectionConfig.colorMode,
      theme: connectionConfig.theme
    };
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // ignore write error
  }
}

function getWorkArea() {
  const cursorPoint = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursorPoint) || screen.getPrimaryDisplay();
  return display.workArea;
}

function applyWindowMode(mode) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  currentMode = mode;
  const wa = getWorkArea();

  if (mode === 'orb') {
    const size = 76;
    mainWindow.setResizable(false);
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    mainWindow.setBounds({
      width: size,
      height: size,
      x: Math.round(wa.x + wa.width - size - 18),
      y: Math.round(wa.y + wa.height - size - 18)
    }, true);
  } else if (mode === 'mini') {
    const width = 410;
    const height = Math.min(640, wa.height - 40);
    mainWindow.setResizable(true);
    mainWindow.setMinimumSize(360, 480);
    mainWindow.setAlwaysOnTop(isAlwaysOnTop, 'screen-saver');
    if (isAlwaysOnTop) mainWindow.moveTop();
    mainWindow.setBounds({
      width,
      height,
      x: Math.round(wa.x + wa.width - width - 18),
      y: Math.round(wa.y + wa.height - height - 18)
    }, true);
  } else if (mode === 'full') {
    const width = Math.min(1180, wa.width - 48);
    const height = Math.min(780, wa.height - 48);
    mainWindow.setResizable(true);
    mainWindow.setMinimumSize(860, 600);
    mainWindow.setAlwaysOnTop(isAlwaysOnTop, 'screen-saver');
    if (isAlwaysOnTop) mainWindow.moveTop();
    mainWindow.setBounds({
      width,
      height,
      x: Math.round(wa.x + (wa.width - width) / 2),
      y: Math.round(wa.y + (wa.height - height) / 2)
    }, true);
  }

  mainWindow.webContents.send('zdrop:mode-changed', { mode: currentMode, alwaysOnTop: isAlwaysOnTop });
}

function createAppIcon() {
  const iconPath = path.join(__dirname, 'icon.png');
  if (fs.existsSync(iconPath)) {
    return nativeImage.createFromPath(iconPath);
  }
  return nativeImage.createEmpty();
}

function setupTray() {
  tray = new Tray(createAppIcon().resize({ width: 16, height: 16 }));
  tray.setToolTip('拾光盒 · MemoBox (Alt+Space)');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '打开右下角小窗',
      click: () => {
        showWindow();
        applyWindowMode('mini');
      }
    },
    {
      label: '展开完整主窗口',
      click: () => {
        showWindow();
        applyWindowMode('full');
      }
    },
    { type: 'separator' },
    {
      label: '退出 拾光盒 MemoBox',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      showWindow();
    }
  });
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function setupNetworkInterceptor() {
  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const candidates = [connectionConfig.serverUrl, connectionConfig.localUrl, connectionConfig.remoteUrl].filter(Boolean);
    if (candidates.length > 0) {
      try {
        const reqUrl = new URL(details.url);
        const matched = candidates.some((u) => {
          try {
            return new URL(u).host === reqUrl.host;
          } catch {
            return false;
          }
        });
        if (matched) {
          if (connectionConfig.clientSecret) {
            details.requestHeaders['X-ZDrop-Client-Secret'] = connectionConfig.clientSecret;
          }
          if (connectionConfig.token && !details.requestHeaders['Authorization']) {
            details.requestHeaders['Authorization'] = `Bearer ${connectionConfig.token}`;
          }
        }
      } catch {
        // ignore invalid URL
      }
    }
    callback({ requestHeaders: details.requestHeaders });
  });
}

function createWindow() {
  const wa = getWorkArea();
  const initW = 410;
  const initH = Math.min(640, wa.height - 40);

  mainWindow = new BrowserWindow({
    title: '拾光盒 · MemoBox',
    icon: createAppIcon(),
    width: initW,
    height: initH,
    x: Math.round(wa.x + wa.width - initW - 18),
    y: Math.round(wa.y + wa.height - initH - 18),
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: true,
    alwaysOnTop: isAlwaysOnTop,
    skipTaskbar: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false
    }
  });
  if (isAlwaysOnTop) {
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  }

  const devUrl = process.env.VITE_DEV_SERVER_URL || (!app.isPackaged && fs.existsSync(path.join(__dirname, '..', 'dist', 'index.html')) ? null : 'http://127.0.0.1:5173');
  const useDev = process.argv.includes('--dev') || process.env.NODE_ENV === 'development';

  if (useDev && devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    const distHtml = path.join(__dirname, '..', 'dist', 'index.html');
    if (fs.existsSync(distHtml)) {
      mainWindow.loadFile(distHtml);
    } else {
      mainWindow.loadURL('http://127.0.0.1:5173');
    }
  }

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

app.on('second-instance', () => {
  showWindow();
});

app.whenReady().then(() => {
  loadPersistedConfig();
  setupNetworkInterceptor();
  createWindow();
  setupTray();

  // 注册全局呼出快捷键 Alt+Space
  globalShortcut.register('Alt+Space', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible() && mainWindow.isFocused()) {
      mainWindow.hide();
    } else {
      showWindow();
      if (currentMode === 'orb') applyWindowMode('mini');
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

// ---------------- IPC 通道 ----------------
ipcMain.handle('zdrop:get-config', () => ({
  ...connectionConfig,
  mode: currentMode,
  alwaysOnTop: isAlwaysOnTop
}));

ipcMain.handle('zdrop:set-config', (_e, next) => {
  savePersistedConfig(next || {});
  return { ...connectionConfig };
});

ipcMain.handle('zdrop:set-mode', (_e, mode) => {
  applyWindowMode(mode);
  return { mode: currentMode, alwaysOnTop: isAlwaysOnTop };
});

ipcMain.handle('zdrop:set-always-on-top', (_e, flag) => {
  isAlwaysOnTop = Boolean(flag);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(isAlwaysOnTop, 'screen-saver');
    if (isAlwaysOnTop) {
      mainWindow.moveTop();
    }
  }
  return { alwaysOnTop: isAlwaysOnTop };
});

ipcMain.handle('zdrop:hide', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
});

ipcMain.handle('zdrop:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
});

ipcMain.handle('zdrop:quit', () => {
  isQuitting = true;
  app.quit();
});

ipcMain.handle('zdrop:open-external', (_e, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    shell.openExternal(url);
  }
});

ipcMain.handle('zdrop:get-auto-launch', () => {
  try {
    return { openAtLogin: Boolean(app.getLoginItemSettings().openAtLogin) };
  } catch {
    return { openAtLogin: false };
  }
});

ipcMain.handle('zdrop:set-auto-launch', (_e, flag) => {
  const enable = Boolean(flag);
  try {
    app.setLoginItemSettings({
      openAtLogin: enable,
      path: process.execPath
    });
    return { openAtLogin: Boolean(app.getLoginItemSettings().openAtLogin) };
  } catch {
    return { openAtLogin: false };
  }
});
