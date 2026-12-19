const { contextBridge, ipcRenderer, webUtils } = require('electron')

async function call(channel, ...args) {
  const { value, error } = await ipcRenderer.invoke(channel, ...args)
  if (error) throw new Error(error)
  return value
}

contextBridge.exposeInMainWorld('launcher', {
  platform: process.platform,
  call,
  // Empty for files that exist only in memory, such as pasted screenshots.
  pathFor: (file) => webUtils.getPathForFile(file),
  onShown: (listener) => ipcRenderer.on('shown', (_event, view) => listener(view))
})
