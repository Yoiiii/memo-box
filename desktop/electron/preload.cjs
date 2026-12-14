const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('zdrop', {
  getConfig: () => ipcRenderer.invoke('zdrop:get-config'),
  setConfig: (next) => ipcRenderer.invoke('zdrop:set-config', next),
  setWindowMode: (mode) => ipcRenderer.invoke('zdrop:set-mode', mode),
  setAlwaysOnTop: (flag) => ipcRenderer.invoke('zdrop:set-always-on-top', flag),
  hideToTray: () => ipcRenderer.invoke('zdrop:hide'),
  minimize: () => ipcRenderer.invoke('zdrop:minimize'),
  quit: () => ipcRenderer.invoke('zdrop:quit'),
  openExternal: (url) => ipcRenderer.invoke('zdrop:open-external', url),
  getAutoLaunch: () => ipcRenderer.invoke('zdrop:get-auto-launch'),
  setAutoLaunch: (flag) => ipcRenderer.invoke('zdrop:set-auto-launch', flag),
  onModeChanged: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('zdrop:mode-changed', handler);
    return () => ipcRenderer.removeListener('zdrop:mode-changed', handler);
  }
});
