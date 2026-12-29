import { realpathSync, statSync } from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { checkoutBinding } from './schema.ts'

export class CheckoutMismatch extends Error {
  constructor() {
    super(
      'This database belongs to a different checkout. Reopen its original folder or use a separate FACTORY_DB.',
    )
  }
}
function digest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

export function checkoutOwner(cwd: string, key: string) {
  const [directoryKey, gitKey] = key.split(':git:')
  const directory = digest(cwd + '\0' + directoryKey)
  const repository = gitKey ? digest(gitKey) : null
  return { directory, repository }
}

export function bindCheckout(db: NodeSQLiteDatabase, cwd: string, key: string) {
  const { directory, repository } = checkoutOwner(cwd, key)
  // The workspace owner lock excludes other processes through this transition.
  const saved = db.select().from(checkoutBinding).get()
  if (!saved) {
    db.insert(checkoutBinding).values({ id: 1, directory, repository }).run()
    return
  }
  if (
    saved.directory !== directory ||
    (saved.repository !== null && saved.repository !== repository)
  )
    throw new CheckoutMismatch()
  if (saved.repository === null && repository) db.update(checkoutBinding).set({ repository }).run()
}

// A recovery copy has the original checkout binding and may have identical
// revisions. A tab from the original service still must not write to it.
export function journalIdentity(file: string) {
  if (file === ':memory:') return randomUUID()
  const stat = statSync(file, { bigint: true })
  return digest([realpathSync(file), stat.dev, stat.ino, stat.birthtimeNs].join('\0'))
}

export function servicePin(checkout: string, journal: string) {
  return digest(checkout + '\0' + journal).slice(0, 24)
}
