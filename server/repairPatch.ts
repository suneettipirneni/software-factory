import { isUtf8 } from 'node:buffer'
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { RepairReview } from '../shared/repairChanges.ts'
import { deliveryIndex } from './deliveryIndex.ts'
import { git } from './workingTree.ts'

const noReplace = '--no-replace-objects'
function reject(): never {
  throw Error(
    'The approved repair does not replay as regular text changes. Refresh and review the files again.',
  )
}

async function verifyHead(cwd: string, head: string) {
  const current = await git(cwd, [noReplace, 'rev-parse', '--verify', 'HEAD^{commit}'])
  if (current.toString() !== head + '\n')
    throw Error('Repair HEAD changed. Restore the approved commit.')
}

function nulRows(data: Buffer) {
  if (!isUtf8(data)) reject()
  const rows = data.toString().split('\0')
  if (rows.pop() !== '') reject()
  return rows
}

function textPath(row: string) {
  const match = /^\d+\t\d+\t(.+)$/.exec(row)
  if (!match) reject()
  return match[1]
}

// A cached apply can freshen the mtime of an existing blob in an alternate.
// Pack only the reviewed preimages locally and disconnect before any writes.
async function isolatePreimages(scratch: string, paths: string[], alternate: string) {
  const entries = nulRows(
    await git(scratch, [noReplace, 'ls-files', '--stage', '-z', '--', ...paths]),
  )
  const blobs = new Set<string>()
  for (const entry of entries) {
    const match = /^100(?:644|755) ([a-f0-9]+) 0\t(.+)$/.exec(entry)
    if (!match || !paths.includes(match[2])) reject()
    blobs.add(match[1])
  }
  if (blobs.size) {
    await git(scratch, [noReplace, 'pack-objects', '--quiet', '.git/objects/pack/pack'], {
      input: [...blobs].join('\n') + '\n',
    })
  }
  await unlink(alternate)
}

export async function prepareRepairPatch(
  cwd: string,
  head: string,
  review: RepairReview,
): Promise<{ patch: string; paths: string[] }> {
  const { patch, paths } = await prepareDeliveryPatch(cwd, head, review)
  return { patch, paths }
}

export async function prepareDeliveryPatch(
  cwd: string,
  head: string,
  review: RepairReview,
): Promise<{ patch: string; paths: string[]; expected: string }> {
  const files = [...review.files, ...review.additions]
  const paths = files.map((f) => f.path)
  const patch = files.map((f) => f.patch).join('')
  if (
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(head) ||
    !files.length ||
    review.files.length > 40 ||
    review.additions.length > 10 ||
    new Set(paths).size !== paths.length ||
    Buffer.byteLength(patch) > 1024 * 1024
  )
    reject()
  for (const file of files) {
    if (
      !file.patch.startsWith('diff --git ') ||
      !file.patch.endsWith('\n') ||
      /\n(?:diff --git |GIT binary patch|Binary files |rename (?:from|to) |copy (?:from|to) )/.test(
        file.patch,
      ) ||
      /[\x00-\x08\x0b\x0e-\x1f\x7f\p{Cs}]/u.test(file.patch) ||
      /[\p{Cc}\p{Bidi_Control}\\:]/u.test(file.path) ||
      file.path
        .split('/')
        .some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')
    )
      reject()
  }
  for (const addition of review.additions) {
    if (!review.untracked.some((f) => f.id === addition.id && f.path === addition.path)) reject()
  }
  await verifyHead(cwd, head)
  const source = await git(cwd, [
    noReplace,
    'rev-parse',
    '--path-format=absolute',
    '--git-path',
    'objects',
  ])
  const objects = source.toString().replace(/\n$/, '')
  if (!isUtf8(source) || !isAbsolute(objects) || /[\r\n]/.test(objects)) reject()

  // A private index alone is insufficient: git apply --cached writes blobs.
  // Give it its own object database and read the base via an alternate.
  let digest: string
  const scratch = await mkdtemp(join(tmpdir(), 'factory-repair-patch-'))
  try {
    const format = head.length === 64 ? 'sha256' : 'sha1'
    await git(scratch, [noReplace, 'init', '--quiet', '--template=', '--object-format=' + format])
    const alternate = join(scratch, '.git', 'objects', 'info', 'alternates')
    const connect = () => writeFile(alternate, objects + '\n', { flag: 'wx' })
    await connect()
    await git(scratch, [noReplace, 'read-tree', head])
    await isolatePreimages(scratch, paths, alternate)
    const parsed = await git(
      scratch,
      [noReplace, 'apply', '--cached', '--numstat', '-z', '--apply', '--whitespace=nowarn', '-'],
      { input: patch },
    )
    const applied = nulRows(parsed).map(textPath)
    if (applied.length !== paths.length || applied.some((path, i) => path !== paths[i])) reject()

    // Git may accept a patch with a mismatched index line or a no-op. Check
    // the resulting index independently, including both sides of each mode.
    await connect()
    const delta = await git(scratch, [
      noReplace,
      'diff',
      '--cached',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--ignore-submodules=none',
      '--raw',
      '--no-abbrev',
      '--numstat',
      '-z',
      head,
      '--',
    ])
    const rows = nulRows(delta)
    if (rows.length !== paths.length * 3) reject()
    const expected = new Map(files.map((file) => [file.path, file.patch]))
    const added = new Set(review.additions.map((file) => file.path))
    for (let i = 0; i < paths.length; i++) {
      const path = rows[2 * i + 1]
      const body = expected.get(path)
      const header =
        /^:(100644|100755|000000) (100644|100755|000000) ([a-f0-9]+) ([a-f0-9]+) ([AMD])$/.exec(
          rows[2 * i],
        )
      if (!header || !body || textPath(rows[2 * paths.length + i]) !== path) reject()
      const [, oldMode, newMode, oldId, newId, status] = header
      if (added.has(path)) {
        if (status !== 'A' || !body.includes('\nnew file mode ' + newMode + '\n')) reject()
      } else if (oldId !== newId) {
        const index = /^index ([a-f0-9]+)\.\.([a-f0-9]+)(?: [0-7]{6})?$/m.exec(body)
        if (!index || index[1] !== oldId || index[2] !== newId) reject()
      } else if (!body.includes('\nold mode ' + oldMode + '\nnew mode ' + newMode + '\n')) reject()
      expected.delete(path)
    }
    if (expected.size) reject()
    digest = await deliveryIndex(scratch, head)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
  await verifyHead(cwd, head)
  return { patch, paths, expected: digest }
}
