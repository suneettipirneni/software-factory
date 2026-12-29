import type { Entry, PatchNote } from '../tasks/types.ts'

export type Patch = {
  entry: Entry
  treePath: string
  index: number
  total: number
  id?: string
}
export type PatchFilter = 'All revisions' | 'Latest only' | 'Unreviewed' | 'Open threads'
export type ReviewCursor =
  | { phase: 'browse'; filter: PatchFilter; file?: string }
  | { phase: 'thread'; note: PatchNote }
  | { phase: 'revision'; id: string }

// Pierre paths are display keys. The original path and its per-file ordinal
// remain authoritative, including if an import mixes absolute and relative paths.
function displayPath(path: string) {
  return (
    path
      .replaceAll('\\', '/')
      .split('/')
      .filter((part) => part && part !== '.' && part !== '..')
      .join('/') || 'Change'
  )
}

export function patchIndex(entries: Entry[]): Patch[] {
  const counts = new Map<string, number>()
  const patches: Patch[] = []
  for (const entry of entries) {
    if (entry.kind !== 'diff') continue
    const index = counts.get(entry.text) ?? 0
    counts.set(entry.text, index + 1)
    patches.push({ entry, treePath: '', index, total: 0 })
  }
  const folders = new Set<string>()
  const paths = new Map<string, string>()
  for (const path of counts.keys()) {
    const display = displayPath(path)
    paths.set(path, display)
    for (let i = display.indexOf('/'); i !== -1; i = display.indexOf('/', i + 1))
      folders.add(display.slice(0, i))
  }
  for (const [raw, display] of paths) {
    let label = display
    let number = 1
    while (folders.has(label)) label = display + ' (' + ++number + ')'
    paths.set(raw, label)
    folders.add(label)
  }
  for (const p of patches) {
    p.treePath = paths.get(p.entry.text)!
    p.total = counts.get(p.entry.text)!
  }
  return patches
}

// Persist only small review marks. A replay with changed contents or provenance
// must never inherit a mark or a thread from the same path and ordinal.
export async function identifyPatches(patches: Patch[], signal?: AbortSignal) {
  const encoder = new TextEncoder()
  const result: Patch[] = []
  for (const p of patches) {
    signal?.throwIfAborted()
    const { text, origin, detail } = p.entry
    const bytes = encoder.encode(JSON.stringify([text, p.index, origin, detail]))
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const id = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
    result.push({ ...p, id })
  }
  return result
}

export function belongsTo(note: PatchNote, patch: Patch) {
  return (
    note.path === patch.entry.text &&
    note.index === patch.index &&
    (!note.patchId || note.patchId === patch.id)
  )
}

export function reviewProgress(patches: Patch[], marks: string[] = [], comments: PatchNote[] = []) {
  const ids = new Set(marks)
  const reviewed = patches.filter((p) => p.id && ids.has(p.id))
  const open = new Set<Patch>()
  const byPath = new Map<string, Patch[]>()
  for (const patch of patches) {
    const group = byPath.get(patch.entry.text)
    if (group) group.push(patch)
    else byPath.set(patch.entry.text, [patch])
  }
  function locate(note: PatchNote) {
    const patch = byPath.get(note.path)?.[note.index]
    return patch && belongsTo(note, patch) ? patch : undefined
  }
  for (const note of comments) {
    if (note.resolved) continue
    const target = locate(note)
    if (target) open.add(target)
  }
  const filters: Record<PatchFilter, Patch[]> = {
    'All revisions': patches,
    'Latest only': patches.filter((p) => p.index === p.total - 1),
    Unreviewed: patches.filter((p) => !p.id || !ids.has(p.id)),
    'Open threads': patches.filter((p) => open.has(p)),
  }
  function toggle(patch: Patch) {
    const next = new Set(reviewed.map((p) => p.id!))
    if (patch.id && patches.includes(patch)) {
      if (next.has(patch.id)) next.delete(patch.id)
      else next.add(patch.id)
    }
    return [...next]
  }
  function locateCursor(cursor: ReviewCursor) {
    const filter = cursor.phase === 'browse' ? cursor.filter : 'All revisions'
    const visible = filters[filter]
    const target =
      cursor.phase === 'thread'
        ? locate(cursor.note)
        : cursor.phase === 'revision'
          ? visible.find((p) => p.id === cursor.id)
          : undefined
    const paths = Array.from(new Set(visible.map((p) => p.treePath)))
    const active =
      cursor.phase === 'browse' && cursor.file && paths.includes(cursor.file)
        ? cursor.file
        : (target?.treePath ?? paths[0])
    const selected = visible.filter((p) => p.treePath === active)
    const start = target ?? selected[0]
    const next =
      patches.slice(patches.indexOf(start) + 1).find((p) => !p.id || !ids.has(p.id)) ??
      filters.Unreviewed[0]
    return { filter, paths, active, selected, target, next }
  }
  return { reviewed, filters, locate, locateCursor, toggle }
}
