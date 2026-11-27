// Bridge between the sandboxed renderer and the main process. Exposes only what the engine needs.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nebula', {
  listGames: () => ipcRenderer.invoke('games:list'),
  start: req => ipcRenderer.invoke('platform:start', req),
  report: result => ipcRenderer.invoke('platform:result', result),
  onLaunch: cb => ipcRenderer.on('launch', (_e, req) => cb(req)),
});
