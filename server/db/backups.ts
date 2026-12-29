import { constants } from 'node:fs'
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  statfs,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { z } from 'zod'
import { CheckoutMismatch } from './ownership.ts'
import type { Backup, BackupReceipt, BackupStatus } from '../../shared/backups.ts'
import {
  checksum,
  databaseBytes,
  detachThreads,
  inspect,
  requireCapacity,
  reserveBytes,
  snapshot,
  type Owner,
} from './backupFile.ts'

const id = z.uuidv4().regex(/^[a-f0-9-]+$/)
const request = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('list') }),
  z.strictObject({ action: z.literal('create'), requestId: id }),
  z.strictObject({ action: z.literal('recover'), requestId: id, id }),
])
const manifest = z.strictObject({
  owner: z.strictObject({ directory: z.string(), repository: z.string().nullable() }),
  created: z.int().positive(),
  bytes: z.int().positive(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  source: id.nullable(),
  jobs: z.int().nonnegative(),
  events: z.int().nonnegative(),
  goals: z.int().nonnegative(),
  interrupted: z.int().nonnegative(),
})
type Manifest = z.infer<typeof manifest>
type Operation = Exclude<z.infer<typeof request>, { action: 'list' }>
type State = { phase: 'idle' } | { phase: 'copying'; key: string; result: Promise<BackupReceipt> }
const invalid = 'Backup missing or changed. Refresh the list and select a verified copy.'

async function exists(path: string) {
  return lstat(path).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e
    return undefined
  })
}
async function folder(path: string) {
  const info = await exists(path)
  if (info && !info.isDirectory()) throw Error('Invalid backup directory.')
  return !!info
}
async function capacity(path: string) {
  const stat = await statfs(path)
  return stat.bavail * stat.bsize
}
function describe(root: string, id: string, info: Manifest): Backup {
  return {
    id,
    created: info.created,
    bytes: info.bytes,
    path: join(root, id, info.source ? 'recovery.sqlite' : 'factory.sqlite'),
  }
}

async function metadata(root: string, key: string, owner: Owner) {
  const dir = join(root, id.parse(key))
  if (!(await folder(dir))) throw Error(invalid)
  const path = join(dir, 'receipt.json')
  const receipt = await exists(path)
  if (!receipt?.isFile() || receipt.size > 4096) throw Error(invalid)
  const info = manifest.parse(JSON.parse(await readFile(path, 'utf8')))
  if (
    info.owner.directory !== owner.directory ||
    (info.owner.repository !== null && info.owner.repository !== owner.repository)
  )
    throw new CheckoutMismatch()
  const file = describe(root, key, info)
  const data = await exists(file.path)
  if (!data?.isFile() || data.size !== file.bytes) throw Error(invalid)
  return { info, file }
}

async function list(root: string, owner: Owner) {
  if (!(await folder(root))) return []
  const files: Backup[] = []
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !id.safeParse(entry.name).success) continue
    try {
      const { file, info } = await metadata(root, entry.name, owner)
      if (!info.source) files.push(file)
    } catch {
      // A removed or incomplete backup must not hide other usable copies.
    }
  }
  return files.sort((a, b) => b.created - a.created).slice(0, 20)
}

function receipt(
  file: Backup,
  { source, jobs, events, goals, interrupted }: Manifest,
): BackupReceipt {
  return { phase: source ? 'recovered' : 'created', file, jobs, events, goals, interrupted }
}

// Publish only a complete directory. An interrupted attempt is never listed.
// Recovery creates a new writable journal and cannot change the open database.
export async function makeCopy(
  root: string,
  owner: Owner,
  operation: Operation,
  check: () => void,
  live?: string,
) {
  const requestId = id.parse(operation.requestId)
  const source = operation.action === 'recover' ? id.parse(operation.id) : null
  if (!(await folder(root))) await mkdir(root, { mode: 0o700 })
  const destination = join(root, requestId)
  if (await folder(destination)) {
    const { file, info } = await metadata(root, requestId, owner)
    if (info.source !== source || (await checksum(file.path)) !== info.digest) throw Error(invalid)
    check()
    return receipt(file, info)
  }
  const temp = await mkdtemp(join(root, '.partial-'))
  const path = join(temp, source ? 'recovery.sqlite' : 'factory.sqlite')
  try {
    const available = await capacity(root)
    check()
    const created = Date.now()
    if (source) {
      const { file, info } = await metadata(root, source, owner)
      if (info.source) throw Error('Choose an original backup.')
      requireCapacity(available, file.bytes)
      await copyFile(file.path, path, constants.COPYFILE_EXCL)
      if ((await checksum(path)) !== info.digest) throw Error(invalid)
      await inspect(path, owner)
      detachThreads(path)
    } else {
      if (!live) throw Error('Missing workspace database.')
      await snapshot(live, path, available)
    }
    const info = {
      owner,
      created,
      source,
      digest: await checksum(path),
      ...(await inspect(path, owner)),
    }
    await writeFile(join(temp, 'receipt.json'), JSON.stringify(info), {
      mode: 0o600,
      flag: 'wx',
      flush: true,
    })
    check()
    await rename(temp, destination)
    return receipt(describe(root, requestId, info), info)
  } catch (error) {
    await rm(temp, { recursive: true, force: true })
    throw error
  }
}

export function workspaceBackups(database: string, owner: Owner, check: () => void) {
  const file = resolve(database)
  const root = file + '.backups'
  let state: State = { phase: 'idle' }
  return async (input: unknown): Promise<BackupStatus | BackupReceipt> => {
    const op = request.parse(input)
    if (database === ':memory:') {
      if (op.action === 'list') return { phase: 'memory' }
      throw Error('Backups require a disk-backed workspace.')
    }
    check()
    if (op.action === 'list') {
      const backups = await list(root, owner)
      const availableBytes = await capacity(dirname(file))
      check()
      return {
        phase: 'ready',
        databaseBytes: databaseBytes(file),
        availableBytes,
        reserveBytes,
        busy: state.phase === 'copying',
        backups,
      }
    }
    const key = JSON.stringify(op)
    if (state.phase === 'copying') {
      if (state.key === key) return state.result
      throw Error('Another copy is in progress. Refresh in a moment.')
    }
    const result = makeCopy(root, owner, op, check, file)
    state = { phase: 'copying', key, result }
    try {
      return await result
    } finally {
      state = { phase: 'idle' }
    }
  }
}
