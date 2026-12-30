import { isUtf8 } from 'node:buffer'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'

const maxBytes = 192 * 1024
export const sensitive =
  /(?:^|[\/_. -])(?:env|secrets?|credentials?|private|private[-_]?key|api[-_]?key|tokens?|passwords?|passwd|auth[-_]?tokens?|id_(?:rsa|dsa|ecdsa|ed25519)|pem|p12|pfx|key|keystore|crt|kdbx|jks|der|gpg|asc|ssh|npmrc|netrc)(?:[\/_. -]|$)/i
const denied = 'Preview unavailable for this path. Choose a regular, non-sensitive text file.'
const changed = 'The new file changed. Refresh and review it again.'

// Git uses C quoting in patch paths. Escape control characters as byte octals.
// Ordinary Unicode is valid UTF-8 with core.quotePath=false.
function quote(name: string) {
  return (
    '"' +
    name.replace(
      /[\x00-\x1f\x7f"\\]/g,
      (c) => '\\' + c.charCodeAt(0).toString(8).padStart(3, '0'),
    ) +
    '"'
  )
}

function addition(path: string, body: string, executable: boolean) {
  const before = quote('a/' + path)
  const after = quote('b/' + path)
  const header =
    'diff --git ' +
    before +
    ' ' +
    after +
    '\nnew file mode ' +
    (executable ? '100755' : '100644') +
    '\n'
  if (!body) return header
  const terminated = body.endsWith('\n')
  const lines = (terminated ? body.slice(0, -1) : body).split('\n')
  return (
    header +
    '--- /dev/null\n+++ ' +
    after +
    '\n@@ -0,0 +1,' +
    lines.length +
    ' @@\n+' +
    lines.join('\n+') +
    '\n' +
    (terminated ? '' : '\\ No newline at end of file\n')
  )
}

async function inspect(root: string, parts: string[]) {
  let dir = root
  for (const component of parts.slice(0, -1)) {
    dir = join(dir, component)
    if (!(await lstat(dir)).isDirectory()) throw Error(denied)
    const nested = await lstat(join(dir, '.git')).catch((error) => {
      if (error.code !== 'ENOENT') throw error
      return undefined
    })
    if (nested) throw Error(denied)
  }
  const path = join(root, ...parts)
  const info = await lstat(path, { bigint: true })
  if (!info.isFile() || info.nlink !== 1n || (await realpath(path)) !== path) throw Error(denied)
  return info
}

// Metadata only. Listing a candidate never opens it for reading.
async function inspectFile(root: string, path: string, limit: number) {
  const parts = path.split('/')
  if (
    !constants.O_NOFOLLOW ||
    sensitive.test(path) ||
    parts.some((p) => !p || p.startsWith('.')) ||
    /[\\\u202a-\u202e\u2066-\u2069]/.test(path)
  )
    throw Error(denied)
  const before = await inspect(root, parts)
  if (before.size > BigInt(limit))
    throw Error(limit === maxBytes ? 'New files are limited to 192 KB.' : 'Artifact too large.')
  return before
}

// Inspect the same file before and after reading either a Git patch or a local artifact.
// Check ancestor directories and compare the open descriptor to the inspected
// file before reading, then recheck for replacement during the bounded read.
export async function inspectNewFile(root: string, path: string) {
  return inspectFile(root, path, maxBytes)
}
export async function snapshotFile(root: string, path: string, limit: number) {
  const before = await inspectFile(root, path, limit)
  const verify = (info: typeof before) => {
    if (
      info.dev !== before.dev ||
      info.ino !== before.ino ||
      info.ctimeNs !== before.ctimeNs ||
      info.mode !== before.mode ||
      info.size !== before.size
    )
      throw Error(changed)
  }
  const handle = await open(
    join(root, path),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )
  try {
    verify(await handle.stat({ bigint: true }))
    const data = Buffer.alloc(Number(before.size))
    let offset = 0
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, offset)
      if (!bytesRead) throw Error(changed)
      offset += bytesRead
    }
    verify(await handle.stat({ bigint: true }))
    verify(await inspectFile(root, path, limit))
    return { data, mode: before.mode }
  } finally {
    await handle.close()
  }
}
export async function newFilePatch(root: string, path: string) {
  const { data, mode } = await snapshotFile(root, path, maxBytes)
  if (!isUtf8(data) || /[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(data.toString()))
    throw Error('Only UTF-8 text files can be previewed.')
  return { patch: addition(path, data.toString(), !!(mode & 0o100n)), mode }
}
