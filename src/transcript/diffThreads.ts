import { getLineIndexForDiff } from '@pierre/diffs'
import type { DiffLineAnnotation, FileDiffMetadata, SelectionSide } from '@pierre/diffs'
import type { PatchNote } from '../tasks/types.ts'

export type LineNote = PatchNote & { line: NonNullable<PatchNote['line']> }
type Annotation = DiffLineAnnotation<LineNote[]>

// getLineIndexForDiff extrapolates through gaps in a partial patch. Only the
// supplied hunk ranges are addressable there, even when an index is returned.
function contains(file: FileDiffMetadata, line: number, side: SelectionSide) {
  if (!Number.isSafeInteger(line) || line < 1) return false
  if (side !== 'additions' && side !== 'deletions') return false
  const old = side === 'deletions'
  if (!file.isPartial) return line <= (old ? file.deletionLines : file.additionLines).length
  return file.hunks.some((h) => {
    const start = old ? h.deletionStart : h.additionStart
    return line >= start && line < start + (old ? h.deletionCount : h.additionCount)
  })
}

export function threadMarkers(file: FileDiffMetadata, path: string, notes: PatchNote[]) {
  const slots = new Map<string, Annotation>()
  for (const note of notes) {
    if (note.path !== path || !note.line) continue
    const { start, end, side = 'additions', endSide = side } = note.line
    if (!contains(file, start, side) || !contains(file, end, endSide)) continue
    const first = getLineIndexForDiff(file, start, side)
    const last = getLineIndexForDiff(file, end, endSide)
    if (!first || !last) continue
    // Reverse drags can span different sides. Order by displayed rows, not
    // by file numbers, and share one Pierre slot for threads on the same row.
    const line =
      first[0] > last[0]
        ? { start: end, side: endSide, end: start, endSide: side }
        : { start, side, end, endSide }
    const key = line.endSide + ':' + line.end
    let slot = slots.get(key)
    if (!slot) {
      slot = { side: line.endSide, lineNumber: line.end, metadata: [] }
      slots.set(key, slot)
    }
    slot.metadata.push({ ...note, line })
  }
  return Array.from(slots.values())
}

export function wantedThread(markers: Annotation[], wanted?: PatchNote) {
  if (!wanted?.line) return
  for (const { metadata } of markers) {
    const match = metadata.find(
      (n) =>
        n.id === wanted.id &&
        n.path === wanted.path &&
        n.index === wanted.index &&
        n.patchId === wanted.patchId,
    )
    if (match) return match
  }
}

// Pierre can paint the same patch more than once as highlighting finishes.
// A new destination supersedes the scheduled jump. User selection takes over
// until Review requests a different thread or explicitly clears the target.
type Jump =
  | { phase: 'idle' }
  | { phase: 'scheduled'; key: string; frame: number }
  | { phase: 'applied' | 'fallback' | 'cancelled'; key: string }

export function threadJump(
  frames = {
    request: (callback: FrameRequestCallback) => requestAnimationFrame(callback),
    cancel: (frame: number) => cancelAnimationFrame(frame),
  },
) {
  let state: Jump = { phase: 'idle' }
  function reset() {
    if (state.phase === 'scheduled') frames.cancel(state.frame)
    state = { phase: 'idle' }
  }
  return {
    reset,
    cancel() {
      if (state.phase === 'idle') return
      if (state.phase === 'scheduled') frames.cancel(state.frame)
      state = { phase: 'cancelled', key: state.key }
    },
    schedule(key: string, apply: () => boolean) {
      if (state.phase !== 'idle' && state.key === key) return
      reset()
      const frame = frames.request(() => {
        if (state.phase !== 'scheduled' || state.frame !== frame) return
        const applied = apply()
        if (state.phase === 'scheduled' && state.frame === frame)
          state = { phase: applied ? 'applied' : 'fallback', key }
      })
      state = { phase: 'scheduled', key, frame }
    },
  }
}
