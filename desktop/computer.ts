import { randomUUID } from 'node:crypto'
import { lstatSync, realpathSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { checkoutId, identity } from '../server/scopes.ts'

type App = { id: string; name: string; path: string; stamp: string }

// Only the native chooser supplies paths. Bind grants to the installed
// bundle and binaries so a replacement requires a new selection.
function stamp(path: string) {
  const bin = join(path, 'Contents/MacOS')
  const files = readdirSync(bin).sort()
  if (realpathSync(path) !== path || realpathSync(bin) !== bin || !files.length)
    throw Error('Invalid app.')
  return [path, join(path, 'Contents/Info.plist'), bin, ...files.map((file) => join(bin, file))]
    .map((file) => {
      const st = lstatSync(file)
      if (st.isSymbolicLink()) throw Error('Invalid app.')
      return [st.dev, st.ino, st.mtimeMs, st.size].join(':')
    })
    .join('/')
}

export function appGrants(
  current: (project: string) => boolean,
  launch: (path: string) => Promise<string>,
  locations = ['/Applications/', '/System/Applications/', join(homedir(), 'Applications') + '/'],
  control?: ReturnType<typeof import('./control.ts').desktopControl>,
) {
  const projects = new Map<string, Map<string, App>>()
  function projectFor(cwd: string) {
    const key = identity(cwd)
    if (!key) throw Error('Workspace unavailable.')
    return checkoutId(cwd, key)
  }
  function grants(project: string) {
    if (!current(project)) throw Error('Workspace changed.')
    const apps = projects.get(project) ?? new Map<string, App>()
    projects.set(project, apps)
    return apps
  }
  function status(project: string) {
    const apps = grants(project)
    for (const app of apps.values()) {
      try {
        if (stamp(app.path) === app.stamp) continue
      } catch {
        /* Removed or replaced. */
      }
      apps.delete(app.id)
    }
    return { apps: [...apps.values()].map(({ id, name }) => ({ id, name })) }
  }
  return {
    status,
    clear: () => {
      control?.stop()
      projects.clear()
    },
    choose(project: string, path: string) {
      const apps = grants(project)
      if (!locations.some((base) => path.startsWith(base)) || !path.endsWith('.app'))
        throw Error('Select an installed application.')
      const name = basename(path, '.app')
      if (!name || /[\x00-\x1f]/.test(name)) throw Error('Invalid application name.')
      const fingerprint = stamp(path)
      for (const item of apps.values()) if (item.path === path) apps.delete(item.id)
      const id = randomUUID()
      apps.set(id, { id, name, path, stamp: fingerprint })
      return status(project)
    },
    revoke(project: string, id: string) {
      grants(project).delete(id)
      return status(project)
    },
    host: {
      bind(cwd: string) {
        return control?.bind(projectFor(cwd), cwd)
      },
      status(cwd: string) {
        return status(projectFor(cwd))
      },
      async open(cwd: string, id: string) {
        const apps = grants(projectFor(cwd))
        const app = apps.get(id)
        if (!app || stamp(app.path) !== app.stamp) throw Error('Choose the app again.')
        if (await launch(app.path)) throw Error('Unable to open app.')
        return app.name
      },
    },
  }
}
