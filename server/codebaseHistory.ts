import { isUtf8 } from 'node:buffer'
import { git } from './workingTree.ts'
import type { FileHistory, FileComparison } from '../shared/codebase.ts'

const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const limit = 20
const stale = 'The checkout or history changed. Refresh the source and reopen history.'
const metadata = (value: string) =>
  value.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 180)
async function currentHead(root: string, path: string) {
  const tracked = await git(root, ['ls-files', '--stage', '-z', '--', path])
  const record = tracked.toString()
  if (
    !/^100(?:644|755) [a-f0-9]+ 0\t/.test(record) ||
    record.slice(record.indexOf('\t') + 1) !== path + '\0'
  )
    throw Error(stale)
  const hash = (await git(root, ['rev-parse', '--verify', 'HEAD^{commit}']).catch(() => null))
    ?.toString()
    .trim()
  if (!hash) {
    const refs = await git(root, ['for-each-ref', '--count=1', '--format=%(objectname)'])
    if (!refs.length) return null
    throw Error(stale)
  }
  if (!oid.test(hash)) throw Error(stale)
  return hash
}
async function history(root: string, path: string, head: string | null): Promise<FileHistory> {
  if (!head) return { head, commits: [], limited: false }
  // No rename following. Only commits affecting this exact path on the first-parent chain.
  const output = await git(
    root,
    [
      '--no-replace-objects',
      'log',
      '--first-parent',
      '--no-renames',
      '--no-show-signature',
      '--no-notes',
      '--no-patch',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '-z',
      '-n',
      String(limit + 1),
      '--format=%H%x00%an%x00%aI%x00%s',
      head,
      '--',
      path,
    ],
    128 * 1024,
  )
  const fields = output.toString().split('\0')
  if (fields.pop() !== '' || fields.length % 4) throw Error('Could not parse local file history.')
  const commits = []
  for (let i = 0; i < fields.length && commits.length < limit; i += 4) {
    const hash = fields[i]
    if (!oid.test(hash)) throw Error(stale)
    commits.push({
      hash,
      author: metadata(fields[i + 1]),
      date: metadata(fields[i + 2]),
      subject: metadata(fields[i + 3]),
    })
  }
  return { head, commits, limited: fields.length > limit * 4 }
}
// Read plain Git blobs instead of invoking diff drivers, conversion commands or filters.
async function blob(root: string, path: string, commit: string, maxBytes: number) {
  const row = (
    await git(root, ['--no-replace-objects', 'ls-tree', '-l', '-z', commit, '--', path], 4096)
  ).toString()
  if (!row) return null
  const info = /^100(?:644|755) blob ([a-f0-9]+) +([0-9]+)\t/.exec(row)
  if (
    !info ||
    !oid.test(info[1]) ||
    row.slice(info[0].length) !== path + '\0' ||
    Number(info[2]) > maxBytes
  )
    throw Error('History requires regular source files up to 192 KiB on both sides.')
  const bytes = await git(root, ['--no-replace-objects', 'cat-file', 'blob', info[1]], maxBytes)
  if (bytes.length !== Number(info[2]) || bytes.includes(0) || !isUtf8(bytes))
    throw Error('Binary history is unavailable.')
  return bytes.toString()
}
export async function fileHistory(
  root: string,
  path: string,
  maxBytes: number,
  selection?: { head: string; hash: string },
): Promise<FileHistory | FileComparison> {
  const head = await currentHead(root, path)
  if (selection && head !== selection.head) throw Error(stale)
  const list = await history(root, path, head)
  let result: FileHistory | FileComparison = list
  if (selection) {
    const { hash } = selection
    if (!list.commits.some((c) => c.hash === hash)) throw Error(stale)
    // Read the recorded parent. Revision walkers treat shallow boundaries as
    // roots, which would otherwise display a misleading all-added patch.
    const raw = await git(root, ['--no-replace-objects', 'cat-file', 'commit', hash], 256 * 1024)
    const line = raw.toString().split('\n', 2)[1] || ''
    const parent = line.startsWith('parent ') ? line.slice(7) : null
    if (parent && !oid.test(parent)) throw Error(stale)
    const before = parent ? await blob(root, path, parent, maxBytes) : null
    const after = await blob(root, path, hash, maxBytes)
    if (before === null && after === null) throw Error(stale)
    result = { hash, parent, before, after }
  }
  if ((await currentHead(root, path)) !== head) throw Error(stale)
  return result
}
