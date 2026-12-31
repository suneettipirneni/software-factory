import { gitPath } from '../gitRuntime.ts'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LandingCandidate } from '../../shared/production/lander.ts'

function git(root: string, args: string[], input?: string, index?: string) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  return execFileSync(
    'git',
    [
      '--no-replace-objects',
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'core.fsmonitor=false',
      ...args,
    ],
    {
      cwd: root,
      input,
      stdio: 'pipe',
      timeout: 15000,
      maxBuffer: 32 * 1024 * 1024,
      env: {
        ...env,
        PATH: gitPath(),
        GIT_NO_LAZY_FETCH: '1',
        GIT_ALLOW_PROTOCOL: '',
        GIT_TERMINAL_PROMPT: '0',
        GIT_LFS_SKIP_SMUDGE: '1',
        GIT_OPTIONAL_LOCKS: '0',
        ...(index && { GIT_INDEX_FILE: index }),
      },
    },
  )
}

export function requireHead(root: string, expected: string, branch: string | null) {
  const target = git(root, ['rev-parse', '--symbolic-full-name', 'HEAD']).toString().trim()
  if (
    !target.startsWith('refs/heads/') ||
    (branch && target !== branch) ||
    !expected ||
    git(root, ['rev-parse', '--verify', 'HEAD']).toString().trim() !== expected
  )
    throw Error(
      'The checkout changed. Verify the target branch and commit, then prepare a fresh landing batch.',
    )
  return target
}

export class PatchConflict extends Error {}

// Only immutable objects go into the target repository. Git's real index, refs,
// checkout and author configuration are never written.
export function syntheticCommit(
  root: string,
  base: string,
  candidates: LandingCandidate[],
  id: string,
) {
  const tree = candidateTree(root, base, candidates)
  const message = ['Factory landing ' + id, ...candidates.map((c) => c.title)].join('\n')
  return git(root, [
    '-c',
    'user.name=Software Factory',
    '-c',
    'user.email=factory@localhost',
    'commit-tree',
    tree,
    '-p',
    base,
    '-m',
    message,
  ])
    .toString()
    .trim()
}

function candidateTree(root: string, base: string, candidates: LandingCandidate[]) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-index-'))
  try {
    const run = (args: string[], input?: string) =>
      git(root, args, input, join(dir, 'index')).toString().trim()
    run(['read-tree', base])
    let tree = run(['write-tree'])
    const original = tree
    for (const candidate of candidates) {
      try {
        run(['apply', '--cached', '--whitespace=nowarn', '-'], candidate.patch)
      } catch (error) {
        const { status, stderr } = error as { status?: number; stderr?: Buffer }
        if (status !== 1 && !/corrupt patch|No valid patches|invalid path/.test(String(stderr)))
          throw error
        throw new PatchConflict('Patch could not be applied for ' + candidate.title)
      }
      const next = run(['write-tree'])
      if (next === tree || next === original)
        throw new PatchConflict('No net change for ' + candidate.title)
      tree = next
    }
    return tree
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// Only a single operator-approved change can update the checked-out branch.
// Never stash, overwrite ignored files, start hooks or contact a remote.
export function fastForwardApproval(
  root: string,
  item: LandingCandidate,
  branch: string,
  commit: string,
  scope: string,
) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) throw Error('Invalid approval commit.')
  const run = (...args: string[]) => git(root, args).toString().trim()
  requireHead(root, item.base, branch)
  if (run('rev-parse', '--show-prefix')) throw Error('Open the repository root before approving.')
  if (
    run('show', '--no-patch', '--format=%P%n%T%n%B', commit) !==
    [
      item.base,
      candidateTree(root, item.base, [item]),
      'Factory landing ' + scope,
      item.title,
    ].join('\n')
  )
    throw Error('The prepared commit does not match this change.')
  const gitDir = run('rev-parse', '--absolute-git-dir')
  if (
    [
      'MERGE_HEAD',
      'CHERRY_PICK_HEAD',
      'REVERT_HEAD',
      'rebase-merge',
      'rebase-apply',
      'sequencer',
      'BISECT_START',
    ].some((name) => existsSync(join(gitDir, name)))
  )
    throw Error('Finish the active Git operation before approving.')
  if (
    git(root, ['ls-files', '-v', '-z'])
      .toString()
      .split('\0')
      .some((line) => line && !line.startsWith('H ')) ||
    run('status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none')
  )
    throw Error('Approval requires a clean checkout and index.')
  requireHead(root, item.base, branch)
  run(
    '-c',
    'submodule.recurse=false',
    'merge',
    '--ff-only',
    '--no-squash',
    '--no-autostash',
    '--no-overwrite-ignore',
    '--no-edit',
    '--no-stat',
    commit,
  )
  requireHead(root, commit, branch)
}

// List the snapshot explicitly. Traversing the commit graph would also export
// earlier revisions, including any secrets that were subsequently removed.
export function snapshotPack(root: string, commit: string) {
  const tree = git(root, ['rev-parse', commit + '^{tree}'])
    .toString()
    .trim()
  const objects = git(root, [
    'ls-tree',
    '--full-tree',
    '-rt',
    '--format=%(objecttype) %(objectname)',
    commit,
  ])
    .toString()
    .trim()
    .split('\n')
  if (objects.some((line) => line.startsWith('commit ')))
    throw Error('Landing exports cannot include submodules.')
  const ids = [commit, tree, ...objects.filter(Boolean).map((line) => line.split(' ')[1])]
  return git(root, ['pack-objects', '--stdout'], ids.join('\n') + '\n').toString('base64')
}

export { git as landingGit }
