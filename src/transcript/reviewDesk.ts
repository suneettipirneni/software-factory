import type { PatchNote } from '../tasks/types'

export type Approval =
  { phase: 'idle' | 'saving' | 'confirmed' } | { phase: 'rejected'; message: string }
type ApprovalEvent =
  { type: 'submit'; allowed: boolean } | { type: 'confirm' } | { type: 'reject'; message: string }

export function transitionApproval(state: Approval, event: ApprovalEvent): Approval {
  if (event.type === 'submit')
    return event.allowed && (state.phase === 'idle' || state.phase === 'rejected')
      ? { phase: 'saving' }
      : state
  if (state.phase !== 'saving') return state
  return event.type === 'confirm'
    ? { phase: 'confirmed' }
    : { phase: 'rejected', message: event.message }
}

export function discussionQueue(notes: PatchNote[] = []) {
  const drafts = notes.filter((n) => n.replyDraft?.trim())
  const remaining = notes.filter((n) => !n.replyDraft?.trim())
  return {
    attention: [...drafts, ...remaining.filter((n) => !n.resolved)],
    resolved: remaining.filter((n) => n.resolved),
    open: notes.filter((n) => !n.resolved).length,
    drafts: drafts.length,
  }
}

export function attachEvidence(current: string | undefined, notes: string[]) {
  const additions = [...new Set(notes)].filter((note) => note.trim() && !current?.includes(note))
  if (!additions.length) return current
  return [current, ...additions].filter(Boolean).join('\n\n')
}
