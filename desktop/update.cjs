const { contextBridge, ipcRenderer } = require('electron')

if (process.isMainFrame) {
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      document.documentElement.dataset.titlebar = 'mac'
    },
    { once: true },
  )
}
if (process.isMainFrame && process.argv.includes('--factory-source-updates')) {
  contextBridge.exposeInMainWorld('factoryUpdate', {
    status: () => ipcRenderer.invoke('factory:update', 'status'),
    build: (sha) => ipcRenderer.invoke('factory:update', 'build', sha),
    install: (sha) => ipcRenderer.invoke('factory:update', 'install', sha),
  })
}
