const { contextBridge, ipcRenderer } = require('electron')

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('factoryUpdate', {
    status: () => ipcRenderer.invoke('factory:update', 'status'),
    build: (sha) => ipcRenderer.invoke('factory:update', 'build', sha),
    install: (sha) => ipcRenderer.invoke('factory:update', 'install', sha),
  })
}
