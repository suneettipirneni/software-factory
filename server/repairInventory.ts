import type { RepairReview } from '../shared/repairChanges.ts'
import { revisionOf } from './revisions.ts'
import { inspectNewFile, newFilePatch } from './untracked.ts'
import { git } from './workingTree.ts'

// Limit both the number and depth of paths inspected, even if none qualify.
const maxCandidates = 512
const maxComponents = 2048

export async function repairInventory(cwd: string, target: string, raw: Buffer) {
  const names = await git(cwd, ['ls-files', '--others', '--exclude-standard', '-z'])
  const paths = names.toString().split('\0')
  if (paths.pop() !== '') throw Error('Incomplete new file inventory.')
  // A staged deletion can become untracked again, including file/directory
  // swaps. Do not offer a second conflicting patch for that path.
  const tracked = new Set<string>()
  const parents = new Set<string>()
  const changes = raw.toString().split('\0')
  for (let i = 1; i < changes.length; i += 2) {
    const name = changes[i]
    tracked.add(name)
    for (let j = name.indexOf('/'); j >= 0; j = name.indexOf('/', j + 1))
      parents.add(name.slice(0, j))
  }
  const untracked: RepairReview['untracked'] = []
  const stamps: string[] = []
  let remaining = maxComponents
  for (const path of paths.slice(0, maxCandidates)) {
    if (untracked.length === 100) break
    const parts = path.split('/')
    remaining -= parts.length
    if (remaining < 0) break
    if (
      path.length > 4096 ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\uFFFD\\:]/u.test(path) ||
      parents.has(path) ||
      tracked.has(path) ||
      parts.some((part) => part.trim() !== part)
    )
      continue
    let overlap = false
    for (let j = path.indexOf('/'); j >= 0; j = path.indexOf('/', j + 1))
      if (tracked.has(path.slice(0, j))) overlap = true
    if (overlap) continue
    // Failed inspections never enter the selectable set. An explicit ID for
    // any missing or rejected entry invalidates the entire request below.
    const stat = await inspectNewFile(cwd, path).catch(() => undefined)
    if (!stat) continue
    untracked.push({ id: revisionOf([target, path]), path })
    stamps.push([stat.dev, stat.ino, stat.mode, stat.size, stat.ctimeNs].join(':'))
  }
  return {
    untracked,
    hidden: paths.length - untracked.length,
    identity: revisionOf([names.toString('base64'), untracked, stamps]),
  }
}

export async function selectedAdditions(
  cwd: string,
  untracked: RepairReview['untracked'],
  selected: string[],
  guard: () => void,
) {
  const requested = new Set(selected)
  const files = untracked.filter((file) => requested.has(file.id))
  if (requested.size !== selected.length || files.length !== selected.length)
    throw Error('New file selection changed. Refresh and select the files again.')
  const additions: RepairReview['additions'] = []
  for (const file of files) {
    guard()
    const { patch } = await newFilePatch(cwd, file.path).catch(() => {
      throw Error('New file unavailable or changed. Select regular UTF-8 text files up to 192 KiB.')
    })
    additions.push({ ...file, patch })
    if (Buffer.byteLength(JSON.stringify(additions)) > 512 * 1024)
      throw Error('Selected new files exceed 512 KiB. Select fewer files.')
  }
  return additions
}
