const { contextBridge, ipcRenderer } = require('electron')

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('factoryComputer', {
    control: (project, action) =>
      ipcRenderer.invoke('factory:computer', 'control', project, action),
    status: (project) => ipcRenderer.invoke('factory:computer', 'status', project),
    choose: (project) => ipcRenderer.invoke('factory:computer', 'choose', project),
    revoke: (project, id) => ipcRenderer.invoke('factory:computer', 'revoke', project, id),
  })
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
