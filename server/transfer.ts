import { lstatSync } from 'node:fs'
import { verifyRepairFiles } from './repairTree.ts'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { combinedBlock, type PatchSelection } from '../shared/tree.ts'
import type { TransferResult } from '../shared/scopes.ts'
import { git, workingTree } from './workingTree.ts'

const changed = 'The checkout changed. Refresh the working tree and review the selection again.'

// The browser supplies only review fingerprints. Never accept patch contents,
// an index location or a destination directory from a request.
async function reviewed(cwd: string, head: string, selection: PatchSelection) {
  const tree = await workingTree(cwd, {})
  if (!('repository' in tree) || !tree.repository || tree.commit !== head) throw Error(changed)
  if (tree.omitted) throw Error('Too many changes to confirm the base for a new worktree.')
  const ids = new Set(selection.files.map((row) => row.id))
  const files = tree.files.filter((f) => ids.has(f.id))
  if (files.length !== selection.files.length) throw Error(changed)
  const blocked = combinedBlock(files, tree.files)
  if (blocked) throw Error(blocked)
  const result = await workingTree(cwd, selection)
  if (!('patch' in result) || !result.patch || result.notice) throw Error(changed)
  if (
    /^(?:(?:new file|deleted file|new|old) mode |index [0-9a-f]+\.\.[0-9a-f]+ )(?:120000|160000)$/m.test(
      result.patch,
    )
  )
    throw Error('Only regular files can be transferred to a new worktree.')
  return { patch: result.patch, paths: files.map((f) => f.path) }
}

async function withHeadIndex<T>(cwd: string, head: string, run: (index: string) => Promise<T>) {
  const scratch = await mkdtemp(join(tmpdir(), 'factory-transfer-'))
  const index = join(scratch, 'index')
  try {
    await git(cwd, ['--no-replace-objects', '-c', 'core.splitIndex=false', 'read-tree', head], {
      temporaryIndex: index,
    })
    return await run(index)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

export async function prepareTransfer(cwd: string, head: string, selection: PatchSelection) {
  const reviewedFiles = await reviewed(cwd, head, selection)
  try {
    // Preflight without writing new blobs into the source repository.
    await withHeadIndex(cwd, head, (temporaryIndex) =>
      git(cwd, ['apply', '--cached', '--check', '--whitespace=nowarn', '-'], {
        temporaryIndex,
        input: reviewedFiles.patch,
      }),
    )
  } catch {
    throw Error(
      'The selection does not apply cleanly to HEAD. Refresh or export the patch separately.',
    )
  }
  return reviewedFiles
}

// A reverse hunk check misses edits outside the patch context. Replay the
// reviewed patch in private and compare every staged path, mode and blob ID.
async function expectedIndex(target: string, head: string, patch: string) {
  const diff = [
    '--no-replace-objects',
    'diff-index',
    '--cached',
    '--raw',
    '--no-abbrev',
    '--no-renames',
    '--ignore-submodules=none',
    '-z',
    head,
    '--',
  ]
  const expected = await withHeadIndex(target, head, async (temporaryIndex) => {
    await git(
      target,
      [
        '--no-replace-objects',
        '-c',
        'core.splitIndex=false',
        'apply',
        '--cached',
        '--whitespace=nowarn',
        '-',
      ],
      {
        temporaryIndex,
        input: patch,
      },
    )
    return git(target, diff, { temporaryIndex })
  })
  if (!expected.length) throw Error(changed)
  return async function verifyIndex() {
    if (!expected.equals(await git(target, diff))) throw Error(changed)
  }
}

// Git apply --index can silently restore a missing tracked file. Keep a
// bounded snapshot of the reviewed paths across the last approval read.
// Walk parents individually so a replaced link cannot redirect the check.
function preimage(root: string, path: string) {
  let current = root
  const parts = path.split('/')
  for (const [index, part] of parts.entries()) {
    if (!part || part === '.' || part === '..') throw Error(changed)
    current = join(current, part)
    const info = lstatSync(current, { bigint: true, throwIfNoEntry: false })
    if (!info) return 'absent'
    if (index < parts.length - 1) {
      if (!info.isDirectory()) throw Error(changed)
    } else {
      if (!info.isFile()) throw Error(changed)
      return [info.dev, info.ino, info.ctimeNs, info.mtimeNs, info.mode, info.size].join(':')
    }
  }
  throw Error(changed)
}

export async function stageTransfer(
  target: string,
  branch: string,
  head: string,
  prepared: Awaited<ReturnType<typeof prepareTransfer>>,
  verify: () => void,
  beforeStage?: () => Promise<void>,
): Promise<TransferResult> {
  async function checkCheckout(phase: 'clean' | 'staged') {
    const tree = await workingTree(target, {})
    if (
      !('repository' in tree) ||
      !tree.repository ||
      tree.branch !== branch ||
      tree.commit !== head ||
      tree.omitted
    )
      throw Error(changed)
    if (phase === 'clean') {
      if (tree.files.length) throw Error(changed)
    } else if (
      tree.files.length !== prepared.paths.length ||
      tree.files.some((f) => f.scope !== 'staged' || !prepared.paths.includes(f.path))
    )
      throw Error(changed)
  }
  try {
    verify()
    await checkCheckout('clean')
    await beforeStage?.()
    verify()
    // Git apply --index can recreate a tracked file deleted after the first
    // status read. Recheck the branch, base, index and files just before writing.
    const ref = await git(target, ['symbolic-ref', 'HEAD'])
    if (ref.toString().trimEnd() !== 'refs/heads/' + branch) throw Error(changed)
    const commit = await git(target, ['rev-parse', '--verify', 'HEAD'])
    if (commit.toString().trimEnd() !== head) throw Error(changed)
    await git(target, ['--no-replace-objects', 'diff-index', '--cached', '--quiet', head, '--'])
    if (beforeStage) {
      verify()
      await verifyRepairFiles(target, branch, head)
    }
    const before = beforeStage ? prepared.paths.map((path) => preimage(target, path)) : undefined
    await git(target, ['--no-replace-objects', 'diff-files', '--quiet', '--'])
    if (before) {
      // A decision may be revoked while Git is running. Do not yield to a
      // pending approval update between the final guard and spawning apply.
      verify()
      if (prepared.paths.some((path, i) => preimage(target, path) !== before[i]))
        throw Error(changed)
    }
    await git(target, ['--no-replace-objects', 'apply', '--index', '--whitespace=nowarn', '-'], {
      input: prepared.patch,
    })
    verify()
    const verifyIndex = await expectedIndex(target, head, prepared.patch)
    await verifyIndex()
    verify()
    await checkCheckout('staged')
    verify()
    // Status alone cannot distinguish a new blob staged at a reviewed path.
    // Recheck after the final guard and read the index last. These independent
    // Git reads detect intervening edits but cannot lock out concurrent writers.
    await checkCheckout('staged')
    if (beforeStage) await verifyRepairFiles(target, branch, head, 'staged')
    await verifyIndex()
    return { phase: 'staged' }
  } catch {
    // A checkout that may contain operator edits must never be reset or removed.
    return {
      phase: 'incomplete',
      message:
        'The worktree was created, but staging could not be verified. Inspect it before continuing.',
    }
  }
}
