import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { lstat, mkdir, readFile, readdir, readlink, realpath, rm } from 'node:fs/promises'
import { isAbsolute, join, sep } from 'node:path'

const execute = promisify(execFile)
async function regular(path: string) {
  const stat = await lstat(path).catch(() => undefined)
  if (!stat) return
  if (!stat.isFile()) throw Error('Expected a regular manifest')
  return readFile(path, 'utf8')
}

// pnpm uses a machine-wide operation lock even with a private store and TMPDIR.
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
      if (
        (!contents && file !== 'pnpm-workspace.yaml') ||
        contents !== (await regular(join(dir, file)))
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
    return true
  } catch {
    if (created) await rm(target, { recursive: true, force: true })
    signal.throwIfAborted()
    return false
  }
}
