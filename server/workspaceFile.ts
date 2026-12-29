import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex').slice(0, 20)
}

// Picker IDs differ depending on which folder was opened first. Journal ownership
// must be the same whether this checkout is the root or a linked project.
export function workspaceFile(
  cwd: string,
  key: string,
  base = join(homedir(), '.software-factory'),
) {
  const legacy = join(base, hash(cwd) + '.sqlite')
  const fingerprint = hash(cwd + '\0' + key)
  const scoped = join(base, fingerprint + '.sqlite')
  if (!existsSync(legacy)) return scoped
  // Bind pre-worktree journals on first open without moving their WAL or lock.
  const claim = legacy + '.identity'
  try {
    writeFileSync(claim, fingerprint, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const owner = readFileSync(claim, 'utf8')
  if (!/^[a-f0-9]{20}$/.test(owner)) throw Error('Invalid workspace identity. Check ' + claim)
  return owner === fingerprint ? legacy : scoped
}
