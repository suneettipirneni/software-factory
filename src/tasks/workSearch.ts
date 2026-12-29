import type { Task } from './types.ts'

const destinations = {
  Prompt: 'Transcript',
  Reply: 'Transcript',
  Team: 'Transcript',
  Command: 'Commands',
  Output: 'Commands',
  Path: 'Changes',
  Review: 'Review',
  Evidence: 'Review',
  Check: 'Review',
} as const
type Category = keyof typeof destinations
export type WorkHit = { category: Category; tab: (typeof destinations)[Category]; snippet: string }
type RecordText = [Category, string]

function* records(task: Task): Generator<RecordText | undefined> {
  let visited = 0
  for (const note of task.comments ?? []) {
    yield ['Review', note.body]
    for (const reply of note.replies ?? []) yield ['Review', reply.body]
  }
  if (task.evidence) yield ['Evidence', task.evidence]
  if (task.failureNote) yield ['Evidence', task.failureNote]
  for (const check of task.acceptance ?? []) yield ['Check', check.text]
  // Prefer actionable paths and command names over mentions in a long reply.
  for (const e of task.entries) {
    if (++visited % 256 === 0) yield undefined
    if (e.kind === 'diff') yield ['Path', e.text]
    else if (e.kind === 'tool') yield ['Command', e.text]
    else if (e.teamUpdate && e.teamUpdate.repo === task.repo && e.teamUpdate.source === task.id)
      yield ['Team', [e.teamUpdate.author, e.teamUpdate.kind, e.teamUpdate.body].join(' · ')]
  }
  for (const note of task.comments ?? []) yield ['Review', note.path]
  for (const e of task.entries) {
    if (++visited % 256 === 0) yield undefined
    if (e.kind === 'user') yield ['Prompt', e.text]
    else if (e.kind === 'assistant') yield ['Reply', e.text]
    else if (e.kind === 'tool' && e.detail) yield ['Output', e.detail]
  }
}

// Lowercasing can expand a character (for example İ → i plus a combining
// dot). Only pay for mapping back to the source if the matched chunk grew.
function sourceOffset(text: string, folded: string, offset: number) {
  if (text.length === folded.length) return offset
  let index = 0
  for (const char of text) {
    offset -= char.toLowerCase().length
    if (offset < 0) return index
    index += char.length
  }
  return index
}

function boundary(value: string, index: number) {
  const code = value.charCodeAt(index)
  return code >= 0xdc00 && code <= 0xdfff && index > 0 ? index - 1 : index
}

// Keep the search literal. Slicing with overlap keeps even multi-megabyte
// imported messages interruptible without missing a match on a boundary.
function* lookup(task: Task, needle: string): Generator<void, WorkHit | undefined> {
  const chunk = Math.max(16384, needle.length)
  for (const record of records(task)) {
    if (!record) {
      yield
      continue
    }
    const [category, value] = record
    if (typeof value !== 'string') continue
    for (let start = 0; start < value.length; start += chunk) {
      const text = value.slice(start, start + chunk + needle.length - 1)
      // Final sigma depends on surrounding text, including chunk boundaries.
      const folded = text.toLowerCase().replaceAll('ς', 'σ')
      const offset = folded.indexOf(needle)
      if (offset >= 0) {
        const at = start + sourceOffset(text, folded, offset)
        const begin = boundary(value, Math.max(0, at - 25))
        const end = boundary(value, Math.min(value.length, at + Math.min(needle.length, 80) + 50))
        const snippet =
          (begin ? '…' : '') +
          value.slice(begin, end).replace(/\s+/g, ' ') +
          (end < value.length ? '…' : '')
        return { category, tab: destinations[category], snippet }
      }
      yield
    }
  }
}

type HitRow = Pick<
  Task,
  'entries' | 'comments' | 'job' | 'evidence' | 'failureNote' | 'acceptance' | 'repo'
> & { hit?: WorkHit }
export type Results = Map<number, HitRow>
export function current(row: HitRow | undefined, t: Task) {
  return (
    row &&
    row.repo === t.repo &&
    row.job === t.job &&
    row.entries === t.entries &&
    row.comments === t.comments &&
    row.evidence === t.evidence &&
    row.failureNote === t.failureNote &&
    row.acceptance === t.acceptance
  )
}

export function* searchWork(
  tasks: Task[],
  needle: string,
  previous: Results,
): Generator<void, Results> {
  const next: Results = new Map()
  const duplicateIds = new Set<number>()
  if (!needle) return next
  const foldedNeedle = needle.toLowerCase().replaceAll('ς', 'σ')
  for (const t of tasks) {
    const duplicate = next.get(t.id)
    if (duplicate) {
      duplicateIds.add(t.id)
      continue
    }
    const old = previous.get(t.id)
    if (old && current(old, t)) next.set(t.id, old)
    else {
      const { entries, comments, job, evidence, failureNote, acceptance, repo } = t
      const hit = yield* lookup(t, foldedNeedle)
      next.set(t.id, { entries, comments, job, evidence, failureNote, acceptance, repo, hit })
    }
    yield
  }
  for (const id of duplicateIds) next.delete(id)
  return next
}

type SearchState =
  | { phase: 'idle' }
  | { phase: 'waiting' | 'scanning'; timer: ReturnType<typeof setTimeout> }
  | { phase: 'closed' }

// Finish the current snapshot even when live tokens arrive faster than the
// search can run. Coalesce those updates into the next refresh.
export function searchSession(needle: string, publish: (rows: Results) => void) {
  let state: SearchState = { phase: 'idle' }
  let latest: Task[] = []
  let results: Results = new Map()
  let scanned: Task[] = []

  function refresh(rows: Task[]) {
    latest = rows
    if (!needle || state.phase !== 'idle') return
    // The inspector addresses sessions by numeric ID. A mixed-project
    // snapshot with colliding IDs cannot safely route either search hit.
    if (
      scanned.length === rows.length &&
      rows.every((t, i) => t.id === scanned[i].id && current(scanned[i], t))
    )
      return
    state = { phase: 'waiting', timer: setTimeout(begin, results.size ? 350 : 120) }
  }
  function begin() {
    if (state.phase !== 'waiting') return
    const snapshot = latest
    const scan = searchWork(snapshot, needle, results)
    function slice() {
      if (state.phase === 'closed') return
      const until = performance.now() + 5
      do {
        const step = scan.next()
        if (step.done) {
          state = { phase: 'idle' }
          scanned = snapshot
          results = step.value
          publish(results)
          if (latest !== snapshot) refresh(latest)
          return
        }
      } while (performance.now() < until)
      state = { phase: 'scanning', timer: setTimeout(slice, 0) }
    }
    slice()
  }
  return {
    refresh,
    close() {
      if (state.phase === 'waiting' || state.phase === 'scanning') clearTimeout(state.timer)
      state = { phase: 'closed' }
    },
  }
}
