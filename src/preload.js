const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('launcher', {
  platform: process.platform,
  // Gives { value } or { error, needsTrust }.
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  // Empty for files that exist only in memory, such as pasted screenshots.
  pathFor: (file) => webUtils.getPathForFile(file),
  onShown: (listener) => ipcRenderer.on('shown', (_event, view, error) => listener(view, error)),
  onUpdate: (listener) => ipcRenderer.on('update', (_event, update) => listener(update)),
  onSessions: (listener) => ipcRenderer.on('sessions', (_event, sessions) => listener(sessions))
})
