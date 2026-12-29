import type { RecordItem } from '../../shared/contracts.ts'
import { sessionCode } from '../../shared/sessionCode.ts'
import { duplicateName } from '../workspace/knowledge.ts'
import type { Update } from './feed.ts'

export const excerptLimit = 1200
export const selectionLimit = 6
export function canReference(p: Update) {
  return (
    !!p.repo.trim() &&
    p.repo !== 'All projects' &&
    !!p.body.trim() &&
    !p.work?.following &&
    (p.author !== 'Factory' || !!p.reply || !!p.work || !!p.issue)
  )
}

function excerpt(p: Update) {
  const body = p.body.trim()
  const date = new Date(p.created)
  const stamp =
    Number.isFinite(date.valueOf()) && p.created > 0
      ? date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
      : 'Date unavailable'
  const byline = [
    p.author,
    '#' + p.channel,
    stamp,
    p.task === undefined ? undefined : sessionCode(p.task),
  ]
    .filter(Boolean)
    .join(' · ')
  const text = body.length > excerptLimit ? body.slice(0, excerptLimit - 1) + '…' : body
  return { id: p.id, byline, text, clipped: body.length > excerptLimit }
}

export function referenceDraft(post: Update, visible: Update[], id: string) {
  const root = post.parent ?? post.id
  const sources = visible.filter(
    (p) =>
      p.repo === post.repo &&
      p.channel === post.channel &&
      (p.parent ?? p.id) === root &&
      canReference(p),
  )
  return {
    repo: post.repo,
    channel: post.channel,
    root,
    id,
    name: ('Team · #' + post.channel + ' · ' + post.author).slice(0, 62),
    sources: sources.map((p) => {
      const source = excerpt(p)
      return { ...source, selected: p.id === post.id, body: source.text }
    }),
  }
}
export type ReferenceDraft = ReturnType<typeof referenceDraft>
type Preparation = { phase: 'blocked'; message: string } | { phase: 'ready'; entry: RecordItem }
export function prepareReference(
  d: ReferenceDraft,
  repo: string,
  visible: Update[],
  records: RecordItem[],
): Preparation {
  const block = (message: string) => ({ phase: 'blocked' as const, message })
  if (!repo.trim() || repo === 'All projects' || repo !== d.repo)
    return block('The project changed. Reopen the message.')
  const selected = d.sources.filter((s) => s.selected)
  if (!selected.length || selected.length > selectionLimit)
    return block('Select 1 to ' + selectionLimit + ' messages.')
  const name = d.name.trim()
  if (!name || name.length > 62) return block('Enter a title of up to 62 characters.')
  for (const s of selected) {
    const matches = visible.filter(
      (p) =>
        p.id === s.id &&
        p.repo === repo &&
        p.channel === d.channel &&
        (p.parent ?? p.id) === d.root,
    )
    if (matches.length !== 1 || !canReference(matches[0]))
      return block('A selected message is no longer available. Reopen the thread.')
    const now = excerpt(matches[0])
    if (now.text !== s.text || now.byline !== s.byline)
      return block('A selected message changed. Reopen it before saving.')
    if (!s.body.trim() || s.body.length > excerptLimit)
      return block('Enter text for each selected message.')
  }
  const body = selected.map((s) => s.byline + '\n' + s.body.trim()).join('\n\n')
  const entry: RecordItem = { id: d.id, kind: 'Knowledge', repo, name, body }
  if (records.some((r) => r.id === entry.id)) return block('This reference already exists.')
  if (duplicateName(records, entry))
    return block('That title is already in Knowledge. Choose another.')
  if (records.some((r) => r.kind === 'Knowledge' && r.repo === repo && r.body === body))
    return block('These excerpts are already saved in this project.')
  return { phase: 'ready', entry }
}

export type Submission =
  | { phase: 'editing'; message?: string }
  | { phase: 'saving'; entry: RecordItem }
  | { phase: 'unconfirmed'; entry: RecordItem; message: string }
  | { phase: 'saved'; entry: RecordItem }
type Event =
  | { type: 'edit' }
  | { type: 'rejected' }
  | { type: 'save'; entry: RecordItem }
  | { type: 'retry' }
  | { type: 'confirmed' | 'failed'; attempt: Submission }

export function submission(state: Submission, event: Event): Submission {
  switch (state.phase) {
    case 'editing':
      if (event.type === 'edit') return { phase: 'editing' }
      if (event.type === 'rejected')
        return {
          phase: 'editing',
          message: 'Could not add the reference. Check the project and title.',
        }
      if (event.type === 'save') return { phase: 'saving', entry: event.entry }
      return state
    case 'saving':
      if (!('attempt' in event) || event.attempt !== state) return state
      return event.type === 'confirmed'
        ? { phase: 'saved', entry: state.entry }
        : {
            phase: 'unconfirmed',
            entry: state.entry,
            message:
              'Save not confirmed. Check workspace saves or retry without creating a second copy.',
          }
    case 'unconfirmed':
      return event.type === 'retry' ? { phase: 'saving', entry: state.entry } : state
    case 'saved':
      return state
  }
}

export function containsReference(rows: RecordItem[], entry: RecordItem) {
  return rows.some(
    (r) =>
      r.kind === 'Knowledge' &&
      r.id === entry.id &&
      r.repo === entry.repo &&
      r.name === entry.name &&
      r.body === entry.body,
  )
}
