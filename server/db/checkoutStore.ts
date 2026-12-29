import { basename, dirname, resolve } from 'node:path'
import { existsSync, realpathSync } from 'node:fs'
import { openStore } from '../storage.ts'
import { workspaceFile } from '../workspaceFile.ts'
import { CheckoutMismatch } from './ownership.ts'

// A folder may become a Git checkout without moving. Prefer its original
// journal. If its .git directory was replaced, use a new, separate journal.
// An explicit file always means exactly that database or an actionable error.
export function checkoutStore(
  cwd: string,
  key: string,
  dist: string,
  override?: string,
  base?: string,
) {
  const migrations = resolve(dist, '../server/db/migrations')
  const [directoryKey] = key.split(':git:')
  const file = override || workspaceFile(cwd, directoryKey, base)
  // Opening the original snapshot can change its WAL mode or run migrations.
  if (override && existsSync(file)) {
    const path = realpathSync(file)
    if (basename(path) === 'factory.sqlite' && dirname(dirname(path)).endsWith('.backups'))
      throw Error('This is a backup. Create a recovery copy before opening it in Factory.')
  }
  try {
    return openStore(cwd, file, migrations, key)
  } catch (error) {
    if (override || !(error instanceof CheckoutMismatch)) throw error
    const alternate = workspaceFile(cwd, key, base)
    if (alternate === file) throw error
    return openStore(cwd, alternate, migrations, key)
  }
}
