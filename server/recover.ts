// Offline recovery must work even if Factory cannot open the original database.
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { makeCopy } from './db/backups.ts'
import { checkoutOwner } from './db/ownership.ts'
import { identity } from './scopes.ts'

async function recover(checkout: string, backup: string) {
  const cwd = realpathSync(checkout)
  const key = identity(cwd)
  if (!key) throw Error('Select the original checkout.')
  const check = () => {
    if (identity(cwd) !== key) throw Error('Checkout changed while recovering.')
  }
  const file = resolve(backup)
  if (basename(file) !== 'factory.sqlite')
    throw Error('Select the factory.sqlite file inside a verified backup folder.')
  const root = dirname(dirname(file))
  const copy = await makeCopy(
    root,
    checkoutOwner(cwd, key),
    {
      action: 'recover',
      id: basename(dirname(file)),
      requestId: randomUUID(),
    },
    check,
  )
  console.log('Verified recovery copy for', cwd)
  console.log(copy.file.path)
  console.log(
    copy.jobs,
    'jobs,',
    copy.events,
    'events,',
    copy.goals,
    'goals,',
    copy.interrupted,
    'unfinished turns.',
  )
  console.log(
    'Stop the original service. Set FACTORY_DB to this new file and open the same checkout.',
  )
}

try {
  if (process.argv.length !== 4)
    throw Error('Usage: pnpm run recover <original-checkout> <backup-folder>/factory.sqlite')
  await recover(process.argv[2], process.argv[3])
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Could not verify the backup.')
  process.exitCode = 1
}
