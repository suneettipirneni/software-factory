import type { TeamDraft } from '../../shared/contracts.ts'

type View =
  { phase: 'closed' } | { phase: 'list'; restore?: string } | { phase: 'discard'; draft: TeamDraft }

type Event =
  { type: 'show' | 'close' | 'keep' } | { type: 'review' | 'discarded'; draft: TeamDraft }

export function draftDialog(view: View, event: Event): View {
  if (event.type === 'close') return { phase: 'closed' }
  switch (view.phase) {
    case 'closed':
      return event.type === 'show' ? { phase: 'list' } : view
    case 'list':
      return event.type === 'review' ? { phase: 'discard', draft: event.draft } : view
    case 'discard':
      if (event.type === 'keep') return { phase: 'list', restore: view.draft.id }
      if (event.type === 'discarded' && event.draft === view.draft) return { phase: 'list' }
      return view
  }
}
