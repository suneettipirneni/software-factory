import { referenceHeader } from '../../shared/reference.ts'
import type { RecordItem, ReferenceReceipt } from '../../shared/contracts.ts'
import { promptLimit } from '../../shared/contracts.ts'
import type { Task } from '../tasks/types.ts'

export type ReferenceSource = Pick<Task, 'repo' | 'references' | 'referenceReceipts' | 'entries'> &
  Partial<Pick<Task, 'stage' | 'id'>>
type Saved = { receipt: ReferenceReceipt; body: string }
type Source = {
  id: string
  note?: RecordItem
  saved?: Saved
  phase: 'current' | 'changed' | 'missing' | 'unverified' | 'ambiguous'
}

// Keep the first user message authoritative, even after a resume appends new turns.
export function auditReferences(task: ReferenceSource, notes: RecordItem[]): Source[] {
  const original = task.entries[0]?.kind === 'user' ? task.entries[0].text : ''
  return (task.references ?? []).map((id, index) => {
    const matches = notes.filter(
      (n) =>
        n.id === id && n.kind === 'Knowledge' && (n.repo === undefined || n.repo === task.repo),
    )
    const note = matches.length === 1 ? matches[0] : undefined
    const receipt = task.referenceReceipts?.[index]
    const saved =
      receipt &&
      receipt.id === id &&
      (receipt.repo === undefined || receipt.repo === task.repo) &&
      original.endsWith(referenceHeader(receipt.version, receipt.name), receipt.start) &&
      receipt.end > receipt.start &&
      receipt.end <= original.length
        ? { receipt, body: original.slice(receipt.start, receipt.end) }
        : undefined
    if (!note) return { id, saved, phase: matches.length ? 'ambiguous' : 'missing' }
    if (!saved) return { id, note, phase: 'unverified' }
    const pinned = saved.receipt
    const same =
      pinned.name === note.name &&
      pinned.repo === note.repo &&
      pinned.savedAt === note.savedAt &&
      pinned.version === (note.history?.length ?? 0) + 1 &&
      saved.body === note.body
    return { id, note, saved, phase: same ? 'current' : 'changed' }
  })
}

export function referenceSelection(
  notes: RecordItem[],
  repo: string,
  ids: string[],
  source?: ReferenceSource,
) {
  const selected: RecordItem[] = []
  const prior = source && source.repo === repo ? auditReferences(source, notes) : []
  if (ids.length > 200 || new Set(ids).size !== ids.length)
    return { phase: 'blocked', selected, message: 'Select up to 200 distinct references.' } as const
  for (const id of ids) {
    const matches = notes.filter(
      (n) => n.kind === 'Knowledge' && (n.repo === undefined || n.repo === repo) && n.id === id,
    )
    if (matches.length !== 1 || !matches[0].body.trim())
      return {
        phase: 'blocked',
        selected,
        message: 'Remove unavailable or ambiguous references before continuing.',
      } as const
    selected.push(matches[0])
  }
  const changed = prior.filter((r) => ids.includes(r.id) && r.phase !== 'current')
  if (!changed.length) return { phase: 'ready', selected } as const
  return {
    phase: 'review',
    selected,
    changed,
    key: JSON.stringify(
      changed.map((r) => [
        r.id,
        r.note!.name,
        r.note!.repo,
        r.note!.savedAt,
        r.note!.history?.length,
        r.note!.body,
      ]),
    ),
  } as const
}

export function promptProblem(prompt: string) {
  if (prompt.length > promptLimit)
    return (
      'Instructions exceed the ' +
      promptLimit.toLocaleString('en-US') +
      ' character limit by ' +
      (prompt.length - promptLimit).toLocaleString('en-US') +
      '. Shorten the brief or remove a reference.'
    )
}
