import { desktopUpdates } from './updates.ts'
import { buildFactory } from './sourceBuild.ts'
import { desktopLifecycle, type Folder, type Workspace } from './lifecycle.ts'
import { identity } from '../server/scopes.ts'
import { isWorkspaceDocument, rendererHandshake } from './navigation.ts'
import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import { join, resolve } from 'node:path'
import { existsSync, realpathSync } from 'node:fs'
import { startFactory } from '../server/service.ts'
const mac = process.platform === 'darwin'
const executable = process.execPath
const bundle = resolve(executable, '../../..')
const updatable = mac && app.isPackaged && bundle.endsWith('/Factory.app')
let active: { window: BrowserWindow; busy: () => boolean } | undefined
const updates = desktopUpdates({
  current: bundle,
  build: buildFactory,
  confirm: (message, detail, action) =>
    dialog.showMessageBoxSync({
      message,
      detail,
      buttons: ['Cancel', action],
      defaultId: 0,
      cancelId: 0,
    }) === 1,
  restart: async (commit) => {
    const owner = active
    if (!owner) throw Error('Reopen the workspace before updating.')
    await lifecycle.install(() => {
      if (owner !== active || owner.busy())
        throw Error('Finish running sessions and pending journal writes before restarting.')
      commit()
      try {
        app.relaunch({ execPath: executable })
      } catch {
        dialog.showErrorBox(
          'Update installed',
          'Automatic restart failed. Open Factory again after it quits.',
        )
      }
    })
  },
})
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
      if (active?.window === candidate) active = undefined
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
      ...(mac ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 14, y: 14 } } : {}),
      backgroundColor: '#0c0d10',
      title: 'Factory',
      webPreferences: {
        additionalArguments: updatable ? ['--factory-source-updates'] : [],
        preload: mac ? join(app.getAppPath(), 'desktop/update.cjs') : undefined,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    })
    candidate = window
    if (updatable)
      window.webContents.ipc.handle('factory:update', (event, action, sha) => {
        if (
          active?.window !== window ||
          event.senderFrame !== window.webContents.mainFrame ||
          !isWorkspaceDocument(event.senderFrame?.url ?? '', backend.url)
        )
          throw Error('Inactive window.')
        return updates.request(action, sha)
      })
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
        active = { window, busy: backend.busy }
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
    if (updates.busy()) {
      dialog.showErrorBox(
        'Update in progress',
        'Wait for the Factory update to finish before quitting.',
      )
      return
    }
    void lifecycle.stop('quit')
  })
  app.on('will-quit', () => {
    updates.dispose()
  })
}
