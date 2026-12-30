import { hash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

export const rendererManifest = 'factory-renderer.json'
export const publicFiles = [
  'factory.svg',
  'builder.webp',
  'lead.webp',
  'reviewer.webp',
  'tester.webp',
]
const maxBytes = 64 * 1024 * 1024
const maxFiles = 4096

export function rendererFile(name: string) {
  return (
    name === 'index.html' ||
    publicFiles.includes(name) ||
    /^assets\/[-\w.]+\.(js|css|woff2|glb|hdr)$/.test(name)
  )
}

type Entry = { name: string; size: number; digest: string }
export function describeAsset(name: string, bytes: Uint8Array): Entry {
  return { name, size: bytes.byteLength, digest: hash('sha256', bytes) }
}

export function validateRenderer(rows: Entry[]): Entry[] {
  if (!Array.isArray(rows) || rows.length > maxFiles) throw Error('Invalid renderer manifest')
  const seen = new Set<string>()
  let total = 0
  for (const { name, size, digest } of rows) {
    if (
      typeof name !== 'string' ||
      !rendererFile(name) ||
      seen.has(name) ||
      !Number.isSafeInteger(size) ||
      size < 0 ||
      typeof digest !== 'string' ||
      !/^[0-9a-f]{64}$/.test(digest)
    )
      throw Error('Invalid renderer entry')
    seen.add(name)
    total += size
  }
  if (!seen.has('index.html') || total > maxBytes) throw Error('Invalid renderer size')
  return rows
}

type Snapshot = Map<string, Buffer>

// Vite cleans dist before writing a new generation. Publish the entire old
// shell and its lazy modules together or none of them. A failed first read
// can retry after the build finishes, without changing any workspace state.
async function capture(dist: string): Promise<Snapshot> {
  const manifest = join(dist, rendererManifest)
  const stat = await lstat(manifest)
  if (!stat.isFile() || stat.size > 1024 * 1024) throw Error('Invalid renderer manifest')
  const rows = validateRenderer(JSON.parse(await readFile(manifest, 'utf8')))
  if (!(await lstat(join(dist, 'assets'))).isDirectory()) throw Error('Invalid asset directory')
  const files: Snapshot = new Map()
  for (let i = 0; i < rows.length; i += 24) {
    await Promise.all(
      rows.slice(i, i + 24).map(async ({ name, size, digest }) => {
        const path = join(dist, name)
        const info = await lstat(path)
        if (!info.isFile() || info.size !== size) throw Error('Incomplete asset')
        const bytes = await readFile(path)
        if (hash('sha256', bytes) !== digest) throw Error('Asset changed')
        files.set(name, bytes)
      }),
    )
  }
  return files
}

type State =
  | { phase: 'idle' }
  | { phase: 'loading'; pending: Promise<Snapshot> }
  | { phase: 'ready'; files: Snapshot }
  | { phase: 'closed' }

export function renderer(dist: string) {
  let state: State = { phase: 'idle' }
  // Packaged Electron already reads an immutable archive. Avoid copying it
  // for each window. Vite development requests go directly to its HMR server.
  const packaged = process.versions.electron && basename(dirname(dist)) === 'app.asar'
  function load() {
    const pending = capture(dist)
    state = { phase: 'loading', pending }
    pending.then(
      (files) => {
        if (state.phase === 'loading' && state.pending === pending)
          state = { phase: 'ready', files }
      },
      () => {
        if (state.phase === 'loading' && state.pending === pending) state = { phase: 'idle' }
      },
    )
    return pending
  }
  function closed() {
    return state.phase === 'closed'
  }
  return {
    async read(name: string) {
      if (!rendererFile(name) || closed()) return
      if (packaged) return readFile(join(dist, name)).catch(() => undefined)
      const files =
        state.phase === 'ready'
          ? state.files
          : await (state.phase === 'loading' ? state.pending : load())
      if (!closed()) return files.get(name)
    },
    close() {
      state = { phase: 'closed' }
    },
  }
}
