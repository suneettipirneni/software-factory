import { createProject } from './newProject.ts'
import { macControl } from './macControl.ts'
import { appGrants } from './computer.ts'
import { attachApps } from '../server/codex/computer.ts'
import { desktopCodex } from '../shared/codexProfile.ts'
import { desktopUpdates } from './updates.ts'
import { buildFactory } from './sourceBuild.ts'
import { desktopLifecycle, type Folder, type Workspace } from './lifecycle.ts'
import { identity } from '../server/scopes.ts'
import { isWorkspaceDocument, rendererHandshake } from './navigation.ts'
import { windowBounds } from './windowBounds.ts'
import { app, BrowserWindow, dialog, Menu, screen, shell } from 'electron'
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
const codex = desktopCodex.find((file) => existsSync(file)) || 'codex'

function folder(path: string) {
  const canonical = realpathSync(resolve(path))
  const key = identity(canonical)
  if (!key) throw Error('Select an available local directory.')
  return { path: canonical, key }
}
async function prepare(target: Folder): Promise<Workspace> {
  const backend = await startFactory(target.path, 0, join(app.getAppPath(), 'dist'), codex)
  let candidate: BrowserWindow | undefined
  let control: ReturnType<typeof macControl> | undefined
  let detachApps: (() => void) | undefined
  function dispose() {
    try {
      control?.stop()
      detachApps?.()
      if (active?.window === candidate) active = undefined
      if (candidate && !candidate.isDestroyed()) candidate.destroy()
    } finally {
      backend.close()
    }
  }
  try {
    const previous = active && !active.window.isDestroyed() ? active.window : undefined
    const maximized = previous?.isMaximized()
    const window = new BrowserWindow({
      show: false,
      ...windowBounds(
        screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea,
        previous?.getNormalBounds(),
      ),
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
    let generation = 0
    const current = (project: string) =>
      active?.window === window &&
      !window.isDestroyed() &&
      isWorkspaceDocument(window.webContents.getURL(), backend.url) &&
      !!backend.checkoutPath(project)
    function selected(project: string) {
      if (!current(project)) return
      const address = new URL(window.webContents.getURL())
      const workspace = new URLSearchParams(address.hash.slice(1)).get('workspace') || 'root'
      return backend.checkoutPath(project, workspace)
    }
    if (mac) {
      control = macControl(window, (project) => !!selected(project))
      window.webContents.on('did-start-navigation', (details) => {
        if (details.isMainFrame) {
          generation++
          control?.stop()
        }
      })
      window.webContents.on('render-process-gone', () => control?.stop())
    }
    const grants = appGrants(current, (path) => shell.openPath(path), undefined, control)
    if (mac)
      window.webContents.ipc.handle('factory:computer', async (event, action, project, id) => {
        const frame = event.senderFrame
        if (!frame || frame !== window.webContents.mainFrame || typeof project !== 'string')
          throw Error('Inactive window.')
        if (action === 'control' && control) {
          if (id === 'stop') {
            // Revocation must work even if checkout validation or status failed.
            generation++
            control.stop()
          }
          const cwd = selected(project)
          if (!cwd) throw Error('Workspace changed.')
          if (id === 'check' || id === 'stop') return control.status(project)
          if (id !== 'start' || !window.isVisible() || !window.isFocused())
            throw Error('Inactive window.')
          const scope = ++generation
          const choice = await dialog.showMessageBox(window, {
            type: 'warning',
            message: 'Allow full computer access for 10 minutes?',
            detail:
              cwd +
              '\n\nNew workspace-write jobs in this project can send the entire main screen, including unrelated windows, to Codex. Approve each foreground app once for input. Agents can change files and accounts outside the checkout. Hide private content and keep oversight of permissions, merges and publishing. Click Stop Factory control in the menu bar to end access.',
            buttons: ['Cancel', 'Start control'],
            defaultId: 0,
            cancelId: 0,
          })
          if (
            scope !== generation ||
            frame !== window.webContents.mainFrame ||
            selected(project) !== cwd
          )
            throw Error('Workspace changed.')
          return choice.response === 1 ? control.start(project) : control.status(project)
        }
        const state = grants.status(project)
        if (action === 'status') return state
        if (action === 'revoke' && typeof id === 'string') return grants.revoke(project, id)
        if (action !== 'choose') throw Error('Unknown permission.')
        if (!window.isVisible()) throw Error('Inactive window.')
        const scope = generation
        const address = frame.url
        const selection = await dialog.showOpenDialog(window, {
          title: 'Allow agents to open an application',
          message:
            'Agents in this project can open the selected app until the workspace closes. This selection only grants launch access.',
          buttonLabel: 'Allow opening',
          defaultPath: '/Applications',
          properties: ['openFile', 'noResolveAliases'],
          filters: [{ name: 'Applications', extensions: ['app'] }],
        })
        if (
          scope !== generation ||
          window.isDestroyed() ||
          frame !== window.webContents.mainFrame ||
          address !== frame.url
        )
          throw Error('Workspace changed.')
        if (selection.canceled || selection.filePaths.length !== 1) return grants.status(project)
        return grants.choose(project, selection.filePaths[0])
      })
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
        if (mac && staged) detachApps = attachApps(grants.host)
        if (staged && maximized) window.maximize()
        staged = false
        if (window.isMinimized()) window.restore()
        backend.resumeAfterShutdown()
        void window.webContents
          .executeJavaScript("window.dispatchEvent(new Event('factory:resumed'))")
          .catch(() => {
            /* Navigation reads the same saved checkpoints on load. */
          })
        window.show()
        window.focus()
      },
      hide() {
        // The hidden macOS window retains the journal but no launch permissions.
        generation++
        grants.clear()
        window.hide()
      },
      async drain() {
        window.setEnabled(false)
        try {
          await rendererHandshake(window.webContents, backend.url, 'save')
          backend.pauseForShutdown()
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
async function newProject() {
  const result = await dialog.showSaveDialog({
    title: 'New project',
    nameFieldLabel: 'Project name',
    buttonLabel: 'Create project',
    defaultPath: join(app.getPath('documents'), 'My app'),
    message: 'Choose a name and location. Factory creates a new folder with local version history.',
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  })
  if (!result.canceled && result.filePath) return folder(await createProject(result.filePath))
}
const lifecycle = desktopLifecycle({
  prepare,
  async choose() {
    if (!active) {
      const { response } = await dialog.showMessageBox({
        message: 'What would you like to work on?',
        detail:
          'Start with an idea or open a project you already have. Your team will meet you in chat.',
        buttons: ['New project…', 'Open project…', 'Cancel'],
        defaultId: 0,
        cancelId: 2,
      })
      if (response === 2) return
      if (response === 0) return newProject()
    }
    const result = await dialog.showOpenDialog({
      title: 'Open a project folder',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (!result.canceled && result.filePaths.length) return folder(result.filePaths[0])
  },
  confirm: () =>
    dialog.showMessageBoxSync({
      message: 'Switching folders pauses active sessions until you reopen this workspace.',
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
                label: 'New project…',
                accelerator: 'CmdOrCtrl+N',
                click: async () => {
                  if (!['active', 'hidden', 'empty'].includes(lifecycle.phase())) return
                  try {
                    const project = await newProject()
                    if (project) await lifecycle.open(project)
                  } catch (error) {
                    dialog.showErrorBox('Could not create project', detail(error))
                  }
                },
              },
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
