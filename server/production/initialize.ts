import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { execFile } from 'node:child_process'
import { lstatSync, renameSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { gitEnvironment } from '../gitRuntime.ts'
import { sensitive } from '../untracked.ts'
import { inspectCheckout } from './checkout.ts'

const execute = promisify(execFile)
const ignore = [
  '.factory-setup-*/',
  'node_modules/',
  '.next/',
  'dist/',
  'build/',
  'target/',
  'coverage/',
  '.venv/',
  '__pycache__/',
  '.cache/',
  '.turbo/',
  '.DS_Store',
  '.software-factory/',
  '.codex/',
  '.ssh/',
  '.aws/',
  '.config/',
  '.gnupg/',
  '.env*',
  '.npmrc',
  '.netrc',
  '*.pem',
  '*.key',
  '*.p12',
  '*.sqlite*',
  '*.db',
  '*.db-*',
  '*.log',
]
const changed = 'The folder changed. Review the files again before creating a commit.'

// Build a disposable repository for both passes. No user index, author config,
// hooks or remotes are involved. Only install the exact tree reviewed in Team.
export async function firstCommit(
  cwd: string,
  guard: () => void,
  approval?: { tree: string; installed: () => void },
) {
  guard()
  const state = inspectCheckout(cwd)
  // Report actionable setup failures on first open. Once a preview has
  // been accepted, a changed checkout must invalidate that approval.
  if (
    !approval &&
    state.phase === 'blocked' &&
    !lstatSync(join(cwd, '.git'), { throwIfNoEntry: false })
  )
    throw Error(state.reason)
  if (state.phase !== 'missing') throw Error(changed)
  const temp = await mkdtemp(join(approval ? cwd : tmpdir(), '.factory-setup-'))
  const metadata = join(temp, '.git')
  const env = { ...gitEnvironment(), GIT_ALLOW_PROTOCOL: '', GIT_LITERAL_PATHSPECS: '1' }
  const opts = { env, timeout: 30000, maxBuffer: 2 * 1024 * 1024 }
  async function git(...args: string[]) {
    const result = await execute(
      'git',
      ['--git-dir=' + metadata, '--work-tree=' + cwd, '-c', 'core.hooksPath=/dev/null', ...args],
      { ...opts, cwd },
    )
    return result.stdout
  }
  try {
    await execute('git', ['init', '-q', '--template=', '-b', 'main'], { ...opts, cwd: temp })
    const excluded = join(metadata, 'info', 'exclude')
    await mkdir(join(metadata, 'info'), { recursive: true })
    await writeFile(excluded, ignore.join('\n') + '\n')
    const names = (await git('ls-files', '--others', '--exclude-standard', '-z'))
      .split('\0')
      .filter(Boolean)
    // FACTORY_DB may be an arbitrary filename inside the selected folder.
    const journal =
      process.env.FACTORY_DB && process.env.FACTORY_DB !== ':memory:'
        ? resolve(process.env.FACTORY_DB)
        : undefined
    const files: string[] = []
    const skipped: string[] = []
    let bytes = 0
    if (names.length > 20000)
      throw Error(
        'Too many files for quick setup. Exclude generated folders in .gitignore and try again.',
      )
    for (const name of names) {
      if (name.endsWith('/') || /[\r\n\ufffd]/.test(name))
        throw Error('Open a single project without nested repositories or unusual filenames.')
      const path = join(cwd, name)
      const stat = await lstat(path)
      if (
        (journal &&
          (path === journal || path.startsWith(journal + '.') || path.startsWith(journal + '-'))) ||
        sensitive.test(name) ||
        /(?:^|\/)(?:\.factory-setup-[^/]*|\.aws|\.config|\.codex|\.software-factory|\.gnupg)(?:\/|$)|\.(?:sqlite.*|db(?:-.*)?)$/i.test(
          name,
        ) ||
        !stat.isFile() ||
        stat.nlink !== 1 ||
        (await realpath(path)) !== path
      ) {
        skipped.push(name)
        continue
      }
      bytes += stat.size
      if (bytes > 256 * 1024 * 1024)
        throw Error(
          'Quick setup supports up to 256 MB. Exclude large files in .gitignore and try again.',
        )
      files.push(name)
    }
    if (skipped.length)
      await writeFile(
        excluded,
        ignore.concat(skipped.map((name) => '/' + name.replace(/[\\*?[\] ]/g, '\\$&'))).join('\n') +
          '\n',
      )
    if (files.length) {
      const list = join(temp, 'paths')
      await writeFile(list, files.join('\0') + '\0')
      await git('add', '--pathspec-from-file=' + list, '--pathspec-file-nul')
    }
    const tree = (await git('write-tree')).trim()
    const staged = (await git('ls-tree', '-r', '-z', tree)).split('\0').filter(Boolean)
    if (
      staged.length !== files.length ||
      staged.some(
        (line, i) =>
          !/^100(?:644|755) blob /.test(line) || line.slice(line.indexOf('\t') + 1) !== files[i],
      )
    )
      throw Error(changed)
    guard()
    if (!approval)
      return {
        phase: 'preview' as const,
        tree,
        files,
        folder: state.folder,
        skipped: skipped.length,
      }
    if (tree !== approval.tree) throw Error(changed)
    await git(
      '-c',
      'user.name=Factory',
      '-c',
      'user.email=factory@localhost',
      'commit',
      '-qm',
      'Initial local snapshot',
      '--allow-empty',
      '--no-gpg-sign',
    )
    guard()
    const target = join(cwd, '.git')
    if (inspectCheckout(cwd).phase !== 'missing' || lstatSync(target, { throwIfNoEntry: false }))
      throw Error(changed)
    const prepared = lstatSync(metadata, { bigint: true })
    if (!prepared.isDirectory()) throw Error(changed)
    renameSync(metadata, target)
    const actual = lstatSync(target, { bigint: true })
    if (actual.ino !== prepared.ino || actual.dev !== prepared.dev) throw Error(changed)
    approval.installed()
    return inspectCheckout(cwd)
  } catch (error) {
    if (approval && lstatSync(join(cwd, '.git'), { throwIfNoEntry: false }))
      throw Error('Git metadata changed during setup. Check the project before starting work.')
    if (error && typeof error === 'object' && 'code' in error)
      throw Error(
        'Could not prepare Git here. Check folder permissions and .gitignore, then try again.',
      )
    throw error
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('inspect') }),
  z.strictObject({ action: z.literal('preview') }),
  z.strictObject({ action: z.literal('initialize'), token: z.uuid() }),
])

export function checkoutSetup() {
  type Runtime = ReturnType<typeof import('../runtime.ts').workspaceRuntime>
  const previews = new WeakMap<Runtime, { tree: string; token: string }>()
  return async (
    runtime: Runtime,
    body: unknown,
    guard: () => void,
    prepare: () => () => string,
  ) => {
    const input = command.parse(body)
    const { cwd } = runtime
    switch (input.action) {
      case 'inspect': {
        const status = inspectCheckout(cwd)
        if (status.phase !== 'missing') return status
        const files = await readdir(cwd)
        guard()
        return { ...status, empty: files.every((name) => name === '.DS_Store') }
      }
      case 'preview': {
        const result = await firstCommit(cwd, guard)
        if (result.phase !== 'preview') throw Error(changed)
        const token = randomUUID()
        previews.set(runtime, { tree: result.tree, token })
        return { ...result, token }
      }
      case 'initialize': {
        const saved = previews.get(runtime)
        if (!saved || saved.token !== input.token) throw Error(changed)
        previews.delete(runtime)
        let adopt: () => string
        return firstCommit(
          cwd,
          () => {
            guard()
            if (
              runtime.runner.activeCount() ||
              runtime.runner.journalStatus().pending ||
              runtime.board.busy() ||
              runtime.production.busy()
            )
              throw Error('Wait for active work to finish before setting up Git.')
            adopt = prepare()
          },
          { tree: saved.tree, installed: () => runtime.adoptRepository(adopt()) },
        )
      }
    }
  }
}
