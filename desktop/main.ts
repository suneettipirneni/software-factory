import { desktopLifecycle, type Folder, type Workspace } from './lifecycle.ts'
import { identity } from '../server/scopes.ts'
import { isWorkspaceDocument, rendererHandshake } from './navigation.ts'
import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import { join, resolve } from 'node:path'
import { existsSync, realpathSync } from 'node:fs'
import { startFactory } from '../server/service.ts'
const mac = process.platform === 'darwin'
const codex =
  [
    '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
    '/Applications/Codex.app/Contents/Resources/codex',
    '/opt/homebrew/bin/codex',
    '/usr/local/bin/codex',
  ].find((file) => existsSync(file)) || 'codex'

function folder(path: string) {
  const canonical = realpathSync(resolve(path))
  const key = identity(canonical)
  if (!key) throw Error('Select an available local directory.')
  return { path: canonical, key }
}
async function prepare(target: Folder): Promise<Workspace> {
  const backend = await startFactory(target.path, 0, join(app.getAppPath(), 'dist'), codex)
  let candidate: BrowserWindow | undefined
  function dispose() {
    try {
      if (candidate && !candidate.isDestroyed()) candidate.destroy()
    } finally {
      backend.close()
    }
  }
  try {
    const window = new BrowserWindow({
      show: false,
      width: 1512,
      height: 960,
      minWidth: 800,
      minHeight: 560,
      backgroundColor: '#090a0c',
      title: 'Factory',
      ...(mac && {
        titleBarStyle: 'hidden',
        trafficLightPosition: { x: 14, y: 14 },
        titleBarOverlay: true,
      }),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    })
    candidate = window
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })
    window.webContents.on('will-navigate', (e, url) => {
      if (!isWorkspaceDocument(url, backend.url)) e.preventDefault()
    })
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) =>
      callback(false),
    )

    window.on('close', (event) => {
      event.preventDefault()
      void lifecycle.stop(mac ? 'close' : 'quit')
    })
    await window.loadURL(backend.url)
    await rendererHandshake(window.webContents, backend.url, 'ready')
    let staged = true
    return {
      ...target,
      show() {
        if (
          staged &&
          (identity(target.path) !== target.key ||
            window.webContents.isCrashed() ||
            window.webContents.isLoadingMainFrame() ||
            !isWorkspaceDocument(window.webContents.getURL(), backend.url))
        )
          throw Error('Workspace changed while opening. Select the folder again.')
        staged = false
        if (window.isMinimized()) window.restore()
        window.show()
        window.focus()
      },
      hide: () => window.hide(),
      async drain() {
        window.setEnabled(false)
        try {
          await rendererHandshake(window.webContents, backend.url, 'save')
        } finally {
          if (!window.isDestroyed()) window.setEnabled(true)
        }
      },
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}
const detail = (error: unknown) => (error instanceof Error ? error.message : String(error))
const lifecycle = desktopLifecycle({
  prepare,
  async choose() {
    const result = await dialog.showOpenDialog({
      title: 'Select a local Codex workspace',
      properties: ['openDirectory'],
    })
    if (!result.canceled && result.filePaths.length) return folder(result.filePaths[0])
  },
  confirm: () =>
    dialog.showMessageBoxSync({
      message: 'Switching folders stops running Codex sessions in this workspace.',
      buttons: ['Cancel', 'Switch folder'],
      cancelId: 0,
    }) === 1,
  report: (error) => dialog.showErrorBox('Workspace unavailable', detail(error)),
  discard: (error) =>
    dialog.showMessageBoxSync({
      type: 'warning',
      message: 'Factory could not save your workspace.',
      detail: detail(error),
      buttons: ['Cancel', 'Quit without saving'],
      defaultId: 0,
      cancelId: 0,
    }) === 1,
  quit: () => app.quit(),
})
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (app.isReady()) void lifecycle.activate()
  })
  app
    .whenReady()
    .then(async () => {
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          ...(mac ? [{ role: 'appMenu' as const }] : []),
          {
            label: 'File',
            submenu: [
              {
                label: 'Open workspace…',
                accelerator: 'CmdOrCtrl+O',
                click: () => void lifecycle.open(),
              },
              { role: 'close' },
            ],
          },
          { role: 'editMenu' },
          { role: 'viewMenu' },
          { role: 'windowMenu' },
        ]),
      )

      app.on('activate', () => {
        void lifecycle.activate()
      })
      if (process.env.FACTORY_WORKSPACE || !app.isPackaged)
        await lifecycle.open(folder(process.env.FACTORY_WORKSPACE || process.cwd()))
      else await lifecycle.open()
    })
    .catch((error) => {
      dialog.showErrorBox('Factory could not start', detail(error))
      app.quit()
    })
  app.on('window-all-closed', () => {
    if (!mac && lifecycle.phase() === 'active') void lifecycle.stop('quit')
  })
  app.on('before-quit', (event) => {
    if (lifecycle.phase() === 'stopped') return
    event.preventDefault()
    void lifecycle.stop('quit')
  })
}
