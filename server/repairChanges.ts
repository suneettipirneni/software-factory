import { isUtf8 } from 'node:buffer'
import { lstat, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { repairInventory, selectedAdditions } from './repairInventory.ts'
import { revisionOf } from './revisions.ts'
import type { RepairChanges, RepairReview } from '../shared/repairChanges.ts'
import { repairContext, type RepairContext } from '../shared/repairs.ts'
import { checkRepairConfig } from './repairTree.ts'
import { git } from './workingTree.ts'

const maxBytes = 512 * 1024
const maxFiles = 40
const diff = [
  '--no-replace-objects',
  '-c',
  'core.attributesFile=/dev/null',
  'diff',
  '--raw',
  '-z',
  '--no-abbrev',
  '--no-ext-diff',
  '--no-textconv',
  '--no-renames',
  '--no-color',
]
function stale(): never {
  throw Error('Repair checkout changed during review. Refresh the changes.')
}

// A worktree diff with submodules ignored also hides staged gitlink edits.
// Recover only their index records, never consulting a submodule checkout.
// Use a reversible byte mapping so even malformed UTF-8 paths stay distinct.
function withStagedLinks(worktree: Buffer, staged: Buffer) {
  const rows = staged.toString('latin1').split('\0')
  const links = new Map<string, string>()
  for (let i = 0; i + 1 < rows.length; i += 2) {
    if (/^:(?:160000 |[0-7]{6} 160000 )/.test(rows[i])) links.set(rows[i + 1], rows[i])
  }
  if (!links.size) return worktree
  const merged = worktree.toString('latin1').split('\0')
  if (merged.pop() !== '' || merged.length % 2) stale()
  // A file-to-gitlink type change can appear in both inventories.
  for (let i = 0; i < merged.length; i += 2) {
    const path = merged[i + 1]
    const link = links.get(path)
    if (link) {
      merged[i] = link
      links.delete(path)
    }
  }
  for (const [path, header] of links) merged.push(header, path)
  return Buffer.from(merged.join('\0') + '\0', 'latin1')
}

async function inventory(cwd: string, repair: RepairContext, guard: () => void) {
  guard()
  if ((await realpath(cwd)) !== resolve(cwd) || (await lstat(join(cwd, '.git'))).isSymbolicLink())
    stale()
  await checkRepairConfig(cwd)
  await verifyPin(cwd, repair)
  const index = await git(cwd, ['ls-files', '-v', '--stage', '-z'], 8 * 1024 * 1024)
  if (
    index
      .toString()
      .split('\0')
      .some((row) => row && !row.startsWith('H '))
  )
    throw Error('Cannot review hidden or conflicted repair files.')
  const [worktree, staged] = await Promise.all([
    git(cwd, [...diff, '--ignore-submodules=all', repair.topic.head, '--']),
    git(cwd, [...diff, '--cached', '--ignore-submodules=none', repair.topic.head, '--']),
  ])
  const raw = withStagedLinks(worktree, staged)
  guard()
  return { index, raw }
}

async function verifyPin(cwd: string, repair: RepairContext) {
  const [branch, head] = await Promise.all([
    git(cwd, ['symbolic-ref', '--quiet', 'HEAD']),
    git(cwd, ['--no-replace-objects', 'rev-parse', '--verify', 'HEAD^{commit}']),
  ])
  if (
    branch.toString() !== 'refs/heads/' + repair.branch + '\n' ||
    head.toString().trim() !== repair.topic.head
  )
    throw Error('Repair branch or HEAD changed. Restore the original checkout.')
}

type Candidate = { path: string; record: string; stamp: string }
async function stamp(cwd: string, path: string) {
  let current = cwd
  const parts = path.split('/')
  for (const [i, name] of parts.entries()) {
    current = join(current, name)
    const stat = await lstat(current, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!stat) return 'missing'
    if (i === parts.length - 1)
      return stat.isFile() && stat.nlink === 1n
        ? [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size, stat.mode].join(':')
        : undefined
    if (!stat.isDirectory()) return undefined
  }
}

async function preview(cwd: string, head: string, { path, record }: Candidate) {
  let bytes: Buffer
  try {
    bytes = await git(
      cwd,
      [
        ...diff,
        '--ignore-submodules=all',
        '--patch',
        '--numstat',
        '--full-index',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        head,
        '--',
        path,
      ],
      maxBytes,
    )
  } catch (error) {
    if (error instanceof Error && error.message === 'Git output exceeds the local preview limit.')
      return
    throw error
  }
  // A literal pathspec can still match a whole directory. Only accept one
  // exact raw record and its matching text numstat before the patch.
  if (!isUtf8(bytes)) return
  const text = bytes.toString()
  if (!text.startsWith(record)) stale()
  const [stats, separator, patch, ...extra] = text.slice(record.length).split('\0')
  if (
    extra.length ||
    separator !== '' ||
    !patch?.startsWith('diff --git ') ||
    /^\d+\t\d+\t(.+)$/.exec(stats)?.[1] !== path
  )
    return
  return patch
}

export async function repairChanges(
  cwd: string,
  repair: RepairContext,
  guard: () => void,
): Promise<RepairChanges> {
  return (await snapshot(cwd, repair, guard)).tracked
}

export async function repairReview(
  cwd: string,
  repair: RepairContext,
  guard: () => void,
  selected: string[],
): Promise<RepairReview> {
  if (
    !Array.isArray(selected) ||
    selected.length > 10 ||
    selected.some((id) => typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id))
  )
    throw Error('Select up to 10 new files by ID.')
  const { pinned, before, tracked, listing, additions, omittedStamps } = await snapshot(
    cwd,
    repair,
    guard,
    [...selected],
  )
  if (!listing) stale()
  const revision = revisionOf({
    target: pinned.target,
    branch: pinned.branch,
    head: pinned.topic.head,
    index: before.index.toString('base64'),
    raw: before.raw.toString('base64'),
    inventory: listing.identity,
    omittedStamps,
    tracked,
    additions,
  })
  return { ...tracked, revision, untracked: listing.untracked, hidden: listing.hidden, additions }
}

async function snapshot(
  cwd: string,
  repair: RepairContext,
  guard: () => void,
  selected?: string[],
) {
  const pinned = repairContext.parse(repair)
  const before = await inventory(cwd, pinned, guard)
  const rows = before.raw.toString().split('\0')
  if (rows.pop() !== '' || rows.length % 2) stale()
  const candidates: Candidate[] = []
  let remainingComponents = 2048
  for (let i = 0; i < rows.length; i += 2) {
    if (!selected && candidates.length >= maxFiles) break
    const header = rows[i],
      path = rows[i + 1]
    if (
      !/^:(?:100644|100755|000000) (?:100644|100755|000000) [a-f0-9]+ [a-f0-9]+ [AMD]$/.test(
        header,
      ) ||
      path.length > 4096 ||
      /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}\uFFFD\\:]/u.test(path) ||
      path
        .split('/')
        .some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')
    )
      continue
    // Approval needs metadata even for safe paths past the patch limit.
    // Fail closed rather than issue a proof for an unchecked tail.
    remainingComponents -= path.split('/').length
    if (selected && (candidates.length >= 512 || remainingComponents < 0))
      throw Error('Too many tracked changes to verify. Reduce the repair scope and refresh.')
    const initial = await stamp(cwd, path)
    if (!initial) continue
    if (initial === 'missing' && !header.endsWith(' D')) stale()
    candidates.push({ path, record: header + '\0' + path + '\0', stamp: initial })
  }
  const listing = selected ? await repairInventory(cwd, pinned.target, before.raw) : undefined
  const additions =
    listing && selected ? await selectedAdditions(cwd, listing.untracked, selected, guard) : []
  const result: RepairChanges = { files: [], omitted: rows.length / 2 }
  let remaining = maxBytes - Buffer.byteLength(JSON.stringify(result))
  for (const candidate of candidates.slice(0, maxFiles)) {
    guard()
    const patch = await preview(cwd, pinned.topic.head, candidate)
    if (!patch) continue
    const file = { path: candidate.path, patch }
    const size = Buffer.byteLength(JSON.stringify(file)) + 1
    if (size > remaining) continue
    remaining -= size
    result.files.push(file)
    result.omitted--
  }
  // Raw Git records alone cannot distinguish consecutive unstaged edits.
  const after = await inventory(cwd, pinned, guard)
  if (!before.raw.equals(after.raw) || !before.index.equals(after.index)) stale()
  if (
    listing &&
    (await repairInventory(cwd, pinned.target, after.raw)).identity !== listing.identity
  )
    stale()
  for (const candidate of candidates)
    if ((await stamp(cwd, candidate.path)) !== candidate.stamp) stale()
  await verifyPin(cwd, pinned)
  guard()
  const included = new Set(result.files.map((file) => file.path))
  const omittedStamps = candidates
    .filter((file) => !included.has(file.path))
    .map((file) => [file.path, file.stamp])
  return { pinned, before, tracked: result, listing, additions, omittedStamps }
}
