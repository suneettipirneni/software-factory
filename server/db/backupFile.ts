import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { chmod, stat } from 'node:fs/promises'
import { backup, DatabaseSync } from 'node:sqlite'
import { CheckoutMismatch, type checkoutOwner } from './ownership.ts'

export type Owner = ReturnType<typeof checkoutOwner>

function size(db: DatabaseSync) {
  const row = db
    .prepare('SELECT page_count * page_size AS bytes FROM pragma_page_count, pragma_page_size')
    .get()
  return Number(row?.bytes)
}

export function databaseBytes(file: string) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return size(db)
  } finally {
    db.close()
  }
}

// Hold a consistent WAL read transaction on an independent connection. Closing
// the renderer or the workspace cannot close SQLite beneath an in-flight copy.
export async function snapshot(file: string, target: string, capacity: number) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    db.exec('BEGIN')
    requireCapacity(capacity, size(db))
    await backup(db, target, { rate: 128 })
  } finally {
    db.close()
  }
  await chmod(target, 0o600)
  const copy = new DatabaseSync(target)
  try {
    // Make the snapshot a single standalone file with no WAL dependencies.
    if (copy.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode !== 'delete')
      throw Error('Could not finalize the database copy.')
  } finally {
    copy.close()
  }
}

export const reserveBytes = 64 * 1024 * 1024
export function requireCapacity(available: number, bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || !(available >= bytes + reserveBytes))
    throw Error('Insufficient space. Free enough for the copy plus 64 MiB for ongoing saves.')
}

export async function checksum(path: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export async function inspect(path: string, owner: Owner) {
  const bytes = (await stat(path)).size
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    if (db.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok')
      throw Error('SQLite could not verify the copy.')
    const binding = db
      .prepare('SELECT directory, repository FROM checkout_binding WHERE id=1')
      .get()
    if (
      binding?.directory !== owner.directory ||
      (binding.repository !== null && binding.repository !== owner.repository)
    )
      throw new CheckoutMismatch()
    const row = db
      .prepare(
        `
      SELECT (SELECT count(*) FROM jobs) AS jobs,
             (SELECT count(*) FROM events) AS events,
             (SELECT count(*) FROM goals) AS goals,
             (SELECT count(*) FROM jobs WHERE outcome='running') AS interrupted
    `,
      )
      .get()!
    return {
      bytes,
      jobs: Number(row.jobs),
      events: Number(row.events),
      goals: Number(row.goals),
      interrupted: Number(row.interrupted),
    }
  } finally {
    db.close()
  }
}

// A Codex thread is external to SQLite. It can have continued after this
// snapshot. Keep its evidence, but never append a restored turn to that thread.
export function detachThreads(path: string) {
  const copy = new DatabaseSync(path)
  try {
    copy.exec('PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE')
    copy.exec('UPDATE jobs SET thread=NULL WHERE thread IS NOT NULL')
    const row = copy.prepare("SELECT body FROM state WHERE name='tasks'").get()
    if (row) {
      const tasks: import('../../shared/contracts.ts').LocalState['tasks'] = JSON.parse(
        String(row.body),
      )
      for (const task of tasks) {
        if (task.source === 'Codex' && task.job) {
          task.resumable = false
          task.recoveredJob = task.job
        }
      }
      copy.prepare("UPDATE state SET body=? WHERE name='tasks'").run(JSON.stringify(tasks))
    }
    copy.exec(
      `UPDATE session_admissions SET body=json_set(body,'$.resumable',json('false'),'$.recoveredJob',job)`,
    )
    copy.exec('COMMIT')
  } finally {
    copy.close()
  }
}
