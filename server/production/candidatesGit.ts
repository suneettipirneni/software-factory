import { disposeTrialFolder } from './dispose.ts'
import { privateDependencies } from './privateDependencies.ts'
import { gitEnvironment } from '../gitRuntime.ts'
import { execFile } from 'node:child_process'
import { lstat, readFile, mkdtemp, mkdir, writeFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)

export async function temporary<T>(work: (root: string) => Promise<T>) {
  const root = await mkdtemp(join(tmpdir(), 'factory-trial-'))
  try {
    return await work(root)
  } finally {
    await disposeTrialFolder(root)
  }
}

// Don't inherit GIT_DIR, alternate object stores, hooks or global filter drivers.
function git(cwd: string, signal: AbortSignal, ...args: string[]) {
  return execute('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd,
    signal,
    timeout: 60000,
    maxBuffer: 2 * 1024 * 1024,
    env: {
      ...gitEnvironment(),
      GIT_ALLOW_PROTOCOL: 'file',
    },
  }).then((result) => result.stdout)
}

type Source = { cwd: string; commit: string; signal: AbortSignal }

export async function checkout(
  { cwd, commit, signal }: Source,
  dir: string,
  patch: string,
  metadata = dir + '.metadata',
) {
  // A reviewer has a writable parent containing both checkouts. Keep the Git
  // objects and indexes outside the granted root, just as for builders.
  await mkdir(dirname(dir), { recursive: true })
  await mkdir(dir)
  await git(
    dir,
    signal,
    'init',
    '--quiet',
    '--template=',
    '--separate-git-dir=' + metadata,
    ...(commit.length === 64 ? ['--object-format=sha256'] : []),
  )
  // A shallow object transfer avoids alternates, shared inodes, remotes,
  // other branches and the working files of the operator.
  await git(
    dir,
    signal,
    'fetch',
    '--quiet',
    '--no-tags',
    '--no-write-fetch-head',
    '--depth=1',
    '--',
    cwd,
    commit,
  )
  await git(dir, signal, 'checkout', '--quiet', '--detach', commit)
  if (patch) {
    const path = join(metadata, 'trial.patch')
    await writeFile(path, patch, { flag: 'wx' })
    await git(dir, signal, 'apply', '--index', '--whitespace=nowarn', path)
    await unlink(path)
  }
  if (await git(dir, signal, 'check-ignore', 'node_modules/.pnpm/lock.yaml').catch(() => '')) {
    if (!(await git(dir, signal, 'ls-files', '--', 'node_modules')))
      await privateDependencies(cwd, dir, signal)
  }
  signal.throwIfAborted()
  const pointer = join(dir, '.git')
  const marker = await readFile(pointer, 'utf8')
  const tree = (await git(dir, signal, 'write-tree')).trim()
  return async (mode: 'patch' | 'baseline' = 'patch') => {
    if (
      !(await lstat(dir)).isDirectory() ||
      !(await lstat(pointer)).isFile() ||
      (await readFile(pointer, 'utf8')) !== marker
    )
      throw Error('Trial Git metadata moved.')
    if (mode === 'baseline') {
      // Tests may write ignored build products in a disposable checkout. Compare
      // against the initial tree (including a revision seed), not just HEAD.
      await git(dir, signal, 'add', '-A', '--', '.')
      if (
        (await git(dir, signal, 'rev-parse', 'HEAD')).trim() !== commit ||
        (await git(dir, signal, 'write-tree')).trim() !== tree
      )
        throw Error('Baseline changed during inspection. Discarded the observation.')
      return ''
    }
    return snapshot({ signal, commit, cwd }, dir, tree)
  }
}

export class TestDeletion extends Error {}

async function snapshot({ signal, commit }: Source, dir: string, priorTree: string) {
  if ((await git(dir, signal, 'rev-parse', 'HEAD')).trim() !== commit)
    throw Error('Trial moved off its pinned commit.')
  await git(dir, signal, 'add', '-A', '--', '.')
  // Allow new regression coverage. Removing lines from existing tests,
  // including a guard introduced in the previous round, needs human review.
  const changes = await git(
    dir,
    signal,
    'diff',
    '--cached',
    '--numstat',
    '--no-renames',
    '-z',
    priorTree,
    '--',
  )
  for (const change of changes.split('\0')) {
    const [, removed, ...parts] = change.split('\t')
    if (
      removed &&
      removed !== '0' &&
      /(?:^|[/.\_-])(?:tests?|__tests__|specs?)(?:$|[/.\_-])/i.test(parts.join('\t'))
    )
      throw new TestDeletion(
        'Trial removed existing test lines. Preserve assertions and add regression coverage separately.',
      )
  }
  const patch = await git(
    dir,
    signal,
    'diff',
    '--cached',
    '--no-ext-diff',
    '--no-textconv',
    '--full-index',
    '--binary',
    commit,
    '--',
  )
  if (!patch || /^new file mode (?:120000|160000)$/m.test(patch))
    throw Error('Expected a code patch without added links or nested repositories.')
  return patch
}
