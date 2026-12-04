// The only bridge between the sandboxed page and the computer: a native
// "Save as" dialog. No Node.js APIs are exposed to the page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  saveFile: (name, bytes) => ipcRenderer.invoke('save-file', String(name), bytes),
  showInFolder: (path) => ipcRenderer.invoke('show-in-folder', String(path)),
});
