import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  readlink,
  realpath,
  rm,
  rename,
  writeFile,
} from 'node:fs/promises'
import { isAbsolute, join, sep } from 'node:path'

const execute = promisify(execFile)
async function regular(path: string) {
  const stat = await lstat(path).catch(() => undefined)
  if (!stat) return
  if (!stat.isFile()) throw Error('Expected a regular manifest')
  return readFile(path, 'utf8')
}

// pnpm 12 verifies both records before running scripts. Preserve the original
// digests and timestamps so pnpm revalidates the relocated manifest normally.
async function copyInstallState(source: string, target: string) {
  const stateName = '.pnpm-workspace-state-v1.json'
  const manifest = await regular(join(source, '.modules.yaml'))
  const state = await regular(join(source, stateName))
  if (!manifest || !state || !manifest.trimStart().startsWith('{')) return
  const from = await realpath(join(source, '..'))
  const to = await realpath(join(target, '..'))
  const projects = Object.keys(JSON.parse(state).projects ?? {})
  if (
    projects.length !== 1 ||
    projects[0] !== from ||
    JSON.parse(manifest).virtualStoreDir !== '.pnpm'
  )
    return
  // Only relocate path keys. JSON round-tripping would truncate nanosecond timestamps.
  const key = (path: string) => JSON.stringify(path) + ':'
  const relocated = state
    .replace(key(from), () => key(to))
    .replace(key(join(from, 'pnpm-lock.yaml')), () => key(join(to, 'pnpm-lock.yaml')))
  await writeFile(join(target, stateName), relocated, { flag: 'wx' })
  await writeFile(join(target, '.modules.yaml'), manifest, { flag: 'wx' })
}

// A different test command does not change the installation. Keep lifecycle
// hooks, dependencies and all other manifest fields part of the comparison.
function installationManifest(raw: string) {
  const manifest = JSON.parse(raw)
  if (
    manifest?.scripts &&
    typeof manifest.scripts === 'object' &&
    !Array.isArray(manifest.scripts)
  ) {
    for (const key of Object.keys(manifest.scripts)) {
      if (key === 'test' || key.startsWith('test:')) delete manifest.scripts[key]
    }
  }
  return JSON.stringify(manifest)
}

// Prefer an existing installation over a download into the worker's private store.
// Copy only a provisioned, matching single-package installation. No hooks,
// package manager, hard links or links back to the original project.
export async function privateDependencies(cwd: string, dir: string, signal: AbortSignal) {
  const source = join(cwd, 'node_modules')
  const target = join(dir, 'node_modules')
  let created = false
  try {
    if (!(await lstat(source)).isDirectory() || !(await lstat(join(source, '.pnpm'))).isDirectory())
      return false
    for (const file of ['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml']) {
      const contents = await regular(join(cwd, file))
      const trial = await regular(join(dir, file))
      if (!contents && file !== 'pnpm-workspace.yaml') return false
      if (
        contents !== trial &&
        !(
          file === 'package.json' &&
          contents &&
          trial &&
          installationManifest(contents) === installationManifest(trial)
        )
      )
        return false
      if (file === 'pnpm-lock.yaml') {
        const lock = contents!
          .split(/^---\r?$/m)
          .at(-1)!
          .trim()
        if (
          !lock ||
          lock !== (await regular(join(source, '.pnpm', 'lock.yaml')))?.trim() ||
          /^(?:  [^ .\n].*:\s*$|.*(?:link:|file:))/m.test(
            lock.split('importers:')[1]?.split(/^\S/m)[0] ?? '',
          )
        )
          return false
      }
    }
    const entries = (await readdir(source)).filter(
      (name) => !name.startsWith('.') || name === '.pnpm' || name === '.bin',
    )
    await mkdir(target)
    created = true
    await execute(
      '/bin/cp',
      [
        process.platform === 'darwin' ? '-cRP' : '-RP',
        ...entries.map((n) => join(source, n)),
        target,
      ],
      { signal },
    )
    const root = await realpath(target)
    const { stdout } = await execute(
      '/usr/bin/find',
      [root, '!', '-type', 'd', '!', '-type', 'f', '-print0'],
      { signal, maxBuffer: 8 * 1024 * 1024 },
    )
    for (const path of stdout.split('\0')) {
      if (!path) continue
      signal.throwIfAborted()
      if (isAbsolute(await readlink(path)) || !(await realpath(path)).startsWith(root + sep))
        throw Error('External dependency link')
    }
    await copyInstallState(source, target)
    signal.throwIfAborted()
    return true
  } catch {
    if (created) {
      // Quarantine an unusable dependency tree alongside the disposable
      // checkout. The outer cleanup removes it without ASAR traversal.
      if (process.versions.electron && process.platform === 'darwin')
        await rename(target, dir + '.unusable-dependencies')
      else await rm(target, { recursive: true, force: true })
    }
    signal.throwIfAborted()
    return false
  }
}
