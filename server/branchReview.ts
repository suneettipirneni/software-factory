import { isUtf8 } from 'node:buffer'
import { lstat, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import type {
  BranchComparison,
  BranchPatch,
  BranchRefs,
  BranchSelection,
} from '../shared/branchReview.ts'
import { revisionOf } from './revisions.ts'
import { git } from './workingTree.ts'

const oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
const selection = {
  branch: z.string().regex(/^(?:HEAD|refs\/heads\/.+)$/),
  head: oid,
  base: z.string().regex(/^refs\/(heads|remotes)\/.+$/),
  tip: oid,
}
const request = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('refs') }),
  z.strictObject({ action: z.literal('compare'), ...selection }),
  z.strictObject({
    action: z.literal('patch'),
    ...selection,
    id: z.string().regex(/^[a-f0-9]{64}$/),
  }),
])
const stale = 'Branch or base changed. Refresh branches and compare again.'
const limit = 600
const read = (cwd: string, args: string[], bytes?: number) =>
  git(cwd, ['--no-replace-objects', ...args], bytes)

async function branches(cwd: string): Promise<BranchRefs> {
  // The shared Git runner stops discovery at the parent of the real checkout.
  const [current, commit, rows] = await Promise.all([
    read(cwd, ['branch', '--show-current']),
    read(cwd, ['rev-parse', '--verify', 'HEAD^{commit}']).catch(() => {
      throw Error('Open a Git checkout with at least one commit to compare branches.')
    }),
    read(cwd, [
      'for-each-ref',
      '--sort=refname',
      '--format=%(refname)%00%(objectname)%00%(objecttype)%00%(symref)',
      'refs/heads/',
      'refs/remotes/',
    ]),
  ])
  if (!isUtf8(current)) throw Error('The current branch name is not valid UTF-8.')
  const branch = current.length ? 'refs/heads/' + current.toString().replace(/\n$/, '') : 'HEAD'
  const head = oid.parse(commit.toString().trim())
  const refs: BranchRefs['refs'] = []
  let omitted = 0
  let matched = branch === 'HEAD'
  for (const row of rows.toString().split('\n')) {
    if (!row) continue
    const [ref, hash, type, symbolic] = row.split('\0')
    if (symbolic || type !== 'commit') continue
    if (ref === branch) {
      matched = hash === head
      continue
    }
    if (refs.length >= limit || ref.includes('\uFFFD')) omitted++
    else refs.push({ ref, oid: oid.parse(hash) })
  }
  if (!matched) throw Error(stale)
  return { branch, head, refs, omitted }
}

async function verify(cwd: string, pin: BranchSelection) {
  const [current] = await Promise.all([branches(cwd), checkAttributes(cwd)])
  if (
    current.branch !== pin.branch ||
    current.head !== pin.head ||
    !current.refs.some((row) => row.ref === pin.base && row.oid === pin.tip)
  )
    throw Error(stale)
}

// info/attributes takes precedence even over an explicit --attr-source.
// Resolve it through Git so linked worktrees check the shared metadata too.
async function checkAttributes(cwd: string) {
  const name = await read(cwd, ['rev-parse', '--git-path', 'info/attributes'])
  const path = resolve(cwd, name.toString().replace(/\n$/, ''))
  const override = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw Error('Cannot verify local Git attribute overrides.')
  })
  if (override && (!override.isFile() || override.size))
    throw Error(
      'Local info/attributes overrides prevent a committed-only review. Use a checkout without overrides.',
    )
}

async function mergeBase(cwd: string, { head, tip }: BranchSelection) {
  const result = await read(cwd, ['merge-base', '--all', head, tip]).catch(() => {
    throw Error('No common ancestor found. Check for unrelated or incomplete Git history.')
  })
  const bases = result.toString().trim().split('\n')
  if (bases.length !== 1)
    throw Error('Multiple merge bases found. Choose a branch with a unique common ancestor.')
  return oid.parse(bases[0])
}

const diff = [
  '-c',
  'core.attributesFile=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'),
  'diff',
  '--diff-algorithm=myers',
  '--no-ext-diff',
  '--no-textconv',
  '--no-renames',
  '--no-color',
  '--submodule=short',
  '--ignore-submodules=none',
  '--numstat',
  '-z',
]

// A dirty or untracked .gitattributes can otherwise turn a committed text
// change into a binary one between the file list and its patch.
async function committedDiff(cwd: string, head: string, args: string[], bytes?: number) {
  const source = '--attr-source=' + head
  try {
    return await read(cwd, [source, ...diff, ...args], bytes)
  } catch (error) {
    // Older Git lacks this option. Never silently fall back to working-tree attributes.
    await read(cwd, [source, '--version']).catch(() => {
      throw Error('Upgrade Git to a version supporting --attr-source to compare committed changes.')
    })
    throw error
  }
}

function stats(record: string) {
  // Split only the two count fields. Tabs and newlines are valid in paths.
  const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(record)
  if (!match) throw Error('Unexpected Git file statistics.')
  const [, added, removed, path] = match
  const binary = added === '-'
  return {
    path,
    additions: binary ? 0 : Number(added),
    deletions: binary ? 0 : Number(removed),
    binary,
  }
}

async function changes(cwd: string, pin: BranchSelection, ancestor: string) {
  const bytes = await committedDiff(cwd, pin.head, [ancestor, pin.head, '--'])
  const files: BranchComparison['files'] = []
  let omitted = 0
  for (const row of bytes.toString().split('\0')) {
    if (!row) continue
    if (files.length === limit || row.includes('\uFFFD')) {
      omitted++
      continue
    }
    const file = stats(row)
    const id = revisionOf([pin.branch, pin.head, pin.base, pin.tip, ancestor, file.path])
    files.push({ id, ...file })
  }
  return { files, omitted }
}

async function history(cwd: string, { head, tip }: BranchSelection) {
  const [counts, log] = await Promise.all([
    read(cwd, ['rev-list', '--left-right', '--count', head + '...' + tip, '--']),
    read(cwd, [
      'log',
      '--no-show-signature',
      '--no-notes',
      '-50',
      '-z',
      '--format=%H%x00%s',
      tip + '..' + head,
      '--',
    ]),
  ])
  const [ahead, behind] = counts.toString().trim().split(/\s+/).map(Number)
  const fields = log.toString().split('\0')
  const commits: BranchComparison['commits'] = []
  for (let i = 0; i < fields.length - 1; i += 2)
    commits.push({ oid: oid.parse(fields[i]), subject: fields[i + 1] })
  return { ahead, behind, commits }
}

async function patch(
  cwd: string,
  ancestor: string,
  head: string,
  file: BranchComparison['files'][number],
): Promise<BranchPatch> {
  if (file.binary) return { patch: '', notice: 'Binary file. Text preview unavailable.' }
  const bytes = await committedDiff(
    cwd,
    head,
    [
      '--patch',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      '--unified=3',
      ancestor,
      head,
      '--',
      file.path,
    ],
    512 * 1024,
  ).catch((error) => {
    if (error.message === 'Git output exceeds the local preview limit.') return null
    throw error
  })
  if (!bytes) return { patch: '', notice: 'Patch exceeds the 512 KB preview limit.' }
  // A literal file path can also name a directory on the other side. Pair Git's
  // ordered NUL-delimited numstat records with patches from the same invocation.
  const split = bytes.indexOf('\0\0')
  if (split < 0) throw Error(stale)
  const paths = bytes
    .subarray(0, split)
    .toString()
    .split('\0')
    .map((row) => stats(row).path)
  const index = paths.indexOf(file.path)
  const body = bytes.subarray(split + 2)
  if (body.includes(0) || !isUtf8(body))
    return { patch: '', notice: 'Text preview requires UTF-8.' }
  // A file type change can produce two sections for a single path.
  if (paths.length === 1 && index === 0) return { patch: body.toString() }
  const patches = body.toString().split(/(?<=\n)(?=diff --git )/)
  if (index < 0 || paths.length !== patches.length || !patches[index]) throw Error(stale)
  return { patch: patches[index] }
}

export async function branchReview(
  directory: string,
  body: unknown,
): Promise<BranchRefs | BranchComparison | BranchPatch> {
  const input = request.parse(body)
  const cwd = await realpath(directory)
  const marker = await lstat(join(cwd, '.git')).catch(() => null)
  if (!marker?.isFile() && !marker?.isDirectory())
    throw Error('Open the root of a Git checkout to compare branches.')
  if (input.action === 'refs') return branches(cwd)
  await verify(cwd, input)
  const ancestor = await mergeBase(cwd, input)
  const { files, omitted } = await changes(cwd, input, ancestor)
  let result: BranchComparison | BranchPatch
  if (input.action === 'patch') {
    const file = files.find((file) => file.id === input.id)
    if (!file) throw Error(stale)
    result = await patch(cwd, ancestor, input.head, file)
  } else {
    const { branch, head, base, tip } = input
    result = { branch, head, base, tip, ancestor, files, omitted, ...(await history(cwd, input)) }
  }
  await verify(cwd, input)
  return result
}
