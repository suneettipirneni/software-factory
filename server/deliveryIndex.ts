import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { checkRepairConfig, verifyRepairFiles } from './repairTree.ts'
import { git } from './workingTree.ts'

const commit = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const literal = '--no-replace-objects'

// Hash the binary record stream, including modes, full blob IDs and raw path
// bytes. Cancel diff.orderFile so the destination and private index agree.
export async function deliveryIndex(cwd: string, head: string): Promise<string> {
  if (!commit.test(head)) throw Error('Expected a full delivery commit ID.')
  const delta = await git(cwd, [
    literal,
    'diff-index',
    '--cached',
    '--raw',
    '--no-abbrev',
    '--no-renames',
    '--ignore-submodules=none',
    '-z',
    process.platform === 'win32' ? '-ONUL' : '-O/dev/null',
    head,
    '--',
  ])
  return createHash('sha256').update(delta).digest('hex')
}

async function pinned(cwd: string, branch: string, head: string) {
  const [ref, oid, admin] = await Promise.all([
    git(cwd, [literal, 'symbolic-ref', '--quiet', 'HEAD']),
    git(cwd, [literal, 'rev-parse', '--verify', 'HEAD^{commit}']),
    git(cwd, [literal, 'rev-parse', '--absolute-git-dir']),
  ])
  if (!ref.equals(Buffer.from('refs/heads/' + branch + '\n')) || oid.toString() !== head + '\n')
    return false
  const dir = admin.toString().replace(/\n$/, '')
  for (const name of ['locked', 'index.lock', 'HEAD.lock']) {
    try {
      await lstat(join(dir, name))
      return false
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return true
}

// A rejected staged check can indicate either ordinary edits or a checkout
// we cannot safely inspect. Only report drift when Git confirms it.
async function dirty(cwd: string) {
  await checkRepairConfig(cwd)
  const [tracked, status] = await Promise.all([
    git(cwd, [literal, 'ls-files', '-v', '-z']),
    git(cwd, [
      literal,
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
      '--ignored=matching',
      '--ignore-submodules=none',
      '--no-renames',
    ]),
  ])
  if (
    tracked
      .toString()
      .split('\0')
      .some((row) => row && !row.startsWith('H '))
  )
    return false
  return status
    .toString()
    .split('\0')
    .some((row) => row && !/^[AMD]  /.test(row))
}

type Inspection = 'matches' | 'changed' | 'unavailable'

export async function inspectDeliveryIndex(
  cwd: string,
  branch: string,
  head: string,
  expected: string,
  guard: () => void,
): Promise<Inspection> {
  if (!commit.test(head) || !/^[a-f0-9]{64}$/.test(expected) || !branch) return 'unavailable'
  try {
    guard()
    if (!(await pinned(cwd, branch, head))) return 'unavailable'
    guard()
    const before = await deliveryIndex(cwd, head)
    guard()
    // The index digest cannot see unstaged edits or hidden flags. Recheck
    // both after the intermediate guard before reporting a match.
    let changed = before !== expected
    for (const pass of ['initial', 'confirm'] as const) {
      try {
        await verifyRepairFiles(cwd, branch, head, 'staged')
      } catch {
        guard()
        if (!(await dirty(cwd))) return 'unavailable'
        changed = true
      }
      if (changed || pass === 'confirm') break
      guard()
    }
    const after = await deliveryIndex(cwd, head)
    if (!(await pinned(cwd, branch, head))) return 'unavailable'
    guard()
    return changed || after !== expected ? 'changed' : 'matches'
  } catch {
    return 'unavailable'
  }
}
