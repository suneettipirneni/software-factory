import { useState } from 'react'
import { Brain, X } from 'lucide-react'
import { Button, Pressable } from '@/components/ui/button'
import type { TeamDraft } from '../../shared/contracts'
import {
  memoryIntent,
  resolveMemory,
  type MemoryIntent,
  type MemoryDecision,
} from '../../shared/production/memoryConversation'
import { useProjectWork } from '../production/ProjectWork'

const scope = { project: 'This project', personal: 'Across projects' }
type Panel =
  | { phase: 'idle' }
  | { phase: 'picked'; draft: TeamDraft; id: string }
  | { phase: 'listing'; key: string; intent: Extract<MemoryIntent, { type: 'list' }> }

export function useMemoryConversation(
  key: string,
  draft: TeamDraft | undefined,
  enabled: boolean,
  dm: boolean,
  focus: () => void,
) {
  const { desk, run } = useProjectWork()
  const [panel, set] = useState<Panel>({ phase: 'idle' })
  const notes = desk.data?.experience?.preferences
  const parsed = enabled && draft ? memoryIntent(draft.body) : undefined
  const feedback = parsed?.type === 'remember' && parsed.kind === 'feedback'
  const intent = dm && feedback && parsed.scope === 'project' ? undefined : parsed
  const target = panel.phase === 'picked' && panel.draft === draft ? panel.id : undefined
  const listing =
    panel.phase === 'listing' && panel.key === key && !draft?.body.trim() ? panel.intent : undefined
  if (panel.phase === 'listing' && (!listing || !enabled)) set({ phase: 'idle' })
  const active = intent ?? listing
  let decision: MemoryDecision | undefined
  if (active) {
    decision =
      !notes && active.type !== 'remember'
        ? {
            phase: 'rejected',
            reason: 'Team memory unavailable. Refresh the project and try again.',
          }
        : resolveMemory(active, notes ?? [], target)
  }
  const only = !!intent && (!feedback || intent.scope === 'personal')
  const blocked =
    only &&
    (decision?.phase === 'choose' || decision?.phase === 'rejected' || desk.phase === 'writing')
  const dismiss = () => {
    set({ phase: 'idle' })
    focus()
  }
  function list() {
    if (intent?.type !== 'list') return
    set({ phase: 'listing', key, intent })
    void run({ type: 'read' })
  }
  const hint = decision && (
    <div
      className="max-h-[22dvh] overflow-y-auto px-2 py-1 text-xs wrap-anywhere text-muted-foreground"
      aria-label="Team memory"
      role="region"
    >
      <div className="flex items-center gap-2">
        <Brain size={14} className="shrink-0" />
        <span role="status" className="min-w-0 flex-1">
          {decision.phase === 'list'
            ? decision.notes.length
              ? 'Saved notes · Only visible here'
              : 'No matching notes on this device.'
            : decision.phase === 'choose'
              ? 'Which note do you mean? Choose one before sending.'
              : decision.phase === 'rejected'
                ? decision.reason
                : decision.phase === 'save'
                  ? 'Remember ' + decision.note.kind + ' · ' + scope[decision.note.scope]
                  : decision.phase === 'update'
                    ? 'Update ' +
                      decision.original.kind +
                      ' · ' +
                      scope[decision.note.scope] +
                      ' · ' +
                      decision.note.text
                    : 'Forget ' + decision.original.kind + ' · ' + scope[decision.original.scope]}
        </span>
        {listing && (
          <Button size="icon-xs" variant="ghost" aria-label="Dismiss saved notes" onClick={dismiss}>
            <X />
          </Button>
        )}
      </div>
      {(decision.phase === 'list' || decision.phase === 'choose') &&
        decision.notes.map((note) => {
          const text = (
            <>
              <span className="text-muted-foreground">
                {scope[note.scope]} · {note.kind}
              </span>{' '}
              <span className="text-foreground">{note.text}</span>
            </>
          )
          return decision.phase === 'choose' && draft ? (
            <Pressable
              className="block w-full cursor-pointer rounded px-2 py-1.5 text-left hover:bg-muted focus-visible:bg-muted"
              key={note.id}
              type="button"
              onClick={() => {
                set({ phase: 'picked', draft, id: note.id })
                focus()
              }}
            >
              {text}
            </Pressable>
          ) : (
            <p className="py-1" key={note.id}>
              {text}
            </p>
          )
        })}
      {(decision.phase === 'update' || decision.phase === 'forget') && (
        <p className="pl-5">
          {decision.original.text}
          {target && (
            <Button variant="link" size="xs" onClick={dismiss}>
              Change selection
            </Button>
          )}
        </p>
      )}
      {decision.phase === 'list' && decision.notes.length > 0 && (
        <p>Try “change my preference from … to …” or “forget my feedback”.</p>
      )}
    </div>
  )
  return { intent, decision, only, blocked, hint, list }
}
