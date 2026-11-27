// Bridge between the sandboxed renderer and the main process. Exposes only what the engine needs.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nebula', {
  listGames: () => ipcRenderer.invoke('games:list'),
  loadGame: id => ipcRenderer.invoke('games:load', id),
  onLaunch: cb => ipcRenderer.on('launch', (_e, id) => cb(id)),
});
