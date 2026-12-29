import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { factorySource, validRevision, type buildSteps } from '../shared/appUpdate.ts'

// Electron's patched fs treats .asar files as folders, leaving the archive
// behind during recursive removal. Work on physical bundles throughout.
const disk: typeof fs = process.versions.electron
  ? createRequire(process.execPath)('original-fs')
  : fs
const { existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync } = disk
const { mkdtemp, rm } = disk.promises
const run = promisify(execFile)
type Step = (typeof buildSteps)[number]
type Command = (program: string, args: string[]) => Promise<string>

export async function compileSource(sha: string, command: Command, progress: (step: Step) => void) {
  if (!validRevision(sha)) throw Error('Invalid revision.')
  progress('Fetch source')
  await command('git', ['init', '--quiet', '--template='])
  await command('git', [
    '-c',
    'http.followRedirects=false',
    'fetch',
    '--depth=1',
    '--no-tags',
    factorySource + '.git',
    'refs/heads/main',
  ])
  const found = await command('git', ['rev-parse', '--verify', 'FETCH_HEAD'])
  if (found.trim() !== sha) throw Error('GitHub main changed. Check for updates again.')
  await command('git', ['checkout', '--quiet', '--detach', sha])
  progress('Install dependencies')
  await command('pnpm', ['install', '--frozen-lockfile'])
  progress('Install Electron')
  await command('pnpm', ['exec', 'install-electron'])
  progress('Build Factory')
  await command('pnpm', ['desktop:package'])
}

function bundle(path: string) {
  if (basename(path) !== 'Factory.app' || !lstatSync(path).isDirectory())
    throw Error('Invalid Factory app.')
  for (const file of ['MacOS/Factory', 'Resources/app.asar', 'Info.plist']) {
    const asset = join(path, 'Contents', file)
    const stat = lstatSync(asset)
    if (!stat.isFile() || !stat.size || (file === 'MacOS/Factory' && !(stat.mode & 0o111)))
      throw Error('Incomplete Factory app.')
  }
  const stat = lstatSync(path)
  return [stat.dev, stat.ino, stat.ctimeMs].join('/')
}

// Reserve both destinations on the same volume. A failed second rename must
// restore the original before returning control to the running window.
export function replacement(current: string, staged: string, backup: string) {
  const original = bundle(current)
  const prepared = bundle(staged)
  return (move: typeof renameSync = renameSync) => {
    if (existsSync(backup) || bundle(current) !== original || bundle(staged) !== prepared)
      throw Error('Factory changed since preparation. Restart and check again.')
    move(current, backup)
    try {
      move(staged, current)
    } catch (error) {
      move(backup, current)
      throw error
    }
  }
}

export async function buildFactory(current: string, sha: string, progress: (step: Step) => void) {
  const startingBundle = bundle(current)
  const home = homedir()
  const path = [
    join(home, '.local/share/fnm/aliases/default/bin'),
    join(home, '.volta/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
    ...(process.env.PATH || '').split(':').filter((p) => p.startsWith('/')),
  ].join(':')
  const cwd = await mkdtemp(join(tmpdir(), 'factory-build-'))
  const env = {
    HOME: home,
    PATH: path,
    TMPDIR: tmpdir(),
    CI: 'true',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    GIT_CEILING_DIRECTORIES: dirname(cwd),
  }
  const command: Command = async (tool, args) => {
    try {
      const { stdout } = await run(tool === 'git' ? '/usr/bin/git' : tool, args, {
        cwd,
        env,
        timeout: 900000,
        maxBuffer: 8388608,
      })
      return stdout
    } catch {
      throw Error(
        tool === 'git'
          ? 'Git failed. Check Git and your connection to GitHub.'
          : 'Build command failed. Check Node 24, pnpm 12, network access and free disk space.',
      )
    }
  }
  try {
    await compileSource(sha, command, progress)
    progress('Stage app')
    const built = join(
      cwd,
      'release',
      process.arch === 'arm64' ? 'mac-arm64' : 'mac',
      'Factory.app',
    )
    bundle(built)
    const dir = mkdtempSync(join(dirname(current), '.factory-update-'))
    const staged = join(dir, 'Factory.app')
    const backup = join(dir, 'Previous', 'Factory.app')
    try {
      mkdirSync(dirname(backup))
      await run('/usr/bin/ditto', [built, staged], { cwd, env, timeout: 120000 })
      if (bundle(current) !== startingBundle)
        throw Error('Factory changed during the build. Restart and check again.')
      const swap = replacement(current, staged, backup)
      return {
        backup,
        install: () => swap(),
        discard: () => {
          // Never remove the previous app, even after a failed rollback.
          if (!existsSync(backup)) rmSync(dir, { recursive: true, force: true })
        },
      }
    } catch (error) {
      await rm(dir, { recursive: true, force: true })
      throw error
    }
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {})
  }
}
