const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  openDocument: () => ipcRenderer.invoke('document:open'),
  restoreDocument: () => ipcRenderer.invoke('document:restore'),
  openDroppedDocument: (file) => {
    let filePath;
    try { filePath = webUtils.getPathForFile(file); } catch { /* Validated below. */ }
    if (!filePath) return Promise.reject(new Error('Sürüklenen dosyanın konumu okunamadı.'));
    return ipcRenderer.invoke('document:open-dropped', filePath);
  },
  confirmDocument: (token) => ipcRenderer.invoke('document:confirm', token),
  discardDocument: (token, options = {}) => ipcRenderer.invoke('document:discard', token, options.forget !== false),
  updateDocumentPosition: (token, position) => ipcRenderer.send('document:update-position', token, position),
  flushDocumentPosition: (token, position) => ipcRenderer.sendSync('document:flush-position', token, position),
  saveDocument: (data) => ipcRenderer.invoke('document:save', data),
  setDirty: (dirty) => ipcRenderer.send('document:dirty', Boolean(dirty)),
  setFullScreen: (value) => ipcRenderer.send('window:set-fullscreen', Boolean(value)),
  onAction: (callback) => {
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('menu:action', listener);
    return () => ipcRenderer.removeListener('menu:action', listener);
  },
  platform: process.platform
});
