import { useState } from 'react'
import { RotateCcw, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Goal } from '../../shared/loops'
import { repeatSlot } from '../../shared/pipelines'
import type { useGoals } from '../goals/useGoals'

type Submission =
  { phase: 'editing' } | { phase: 'sending' | 'uncertain'; text: string; receipt: string }

export function RetryStall({
  goal,
  job,
  draft,
  from,
  control,
  sent,
}: {
  goal: Goal
  job: string
  draft: string
  from?: { repo: string; channel: string; root: string }
  control: ReturnType<typeof useGoals>
  sent: (text: string) => void
}) {
  const [state, set] = useState<Submission>({ phase: 'editing' })
  const text = draft.trim()
  const uncertain = state.phase === 'uncertain' && state.text === text
  const occupied = control.goals.some((g) => g.id !== goal.id && g.status === 'running')
  const disabled =
    occupied || control.busy || state.phase === 'sending' || !text || text.length > 4000
  const next = goal.pipeline?.steps[repeatSlot(goal.pipeline)]
  async function resume() {
    if (disabled) return
    const receipt = uncertain ? state.receipt : crypto.randomUUID()
    set({ phase: 'sending', receipt, text })
    const ok = await control.load({
      action: 'retry-stall',
      id: goal.id,
      job,
      receipt,
      guidance: text,
      from,
    })
    if (ok) sent(text)
    else set({ phase: 'uncertain', receipt, text })
  }
  return (
    <section
      aria-label="Retry paused delivery"
      className="flex min-w-0 flex-wrap items-center gap-2 border-t border-amber-400/25 bg-amber-400/5 px-3 py-2 text-xs"
    >
      <div className="min-w-0 flex-1 basis-52">
        <strong className="wrap-anywhere">
          Cycle {goal.cycle} paused · {next?.name || next?.role || 'Builder'} is next
        </strong>
        <div role="status" className="mt-1 text-muted-foreground">
          {occupied
            ? 'Wait for the active delivery to finish.'
            : uncertain
              ? 'Retry unconfirmed. Check the thread before trying again.'
              : text.length > 4000
                ? 'Shorten guidance to 4,000 characters.'
                : 'Resume sends your guidance. Post only adds a reply.'}
        </div>
      </div>
      <div className="grid gap-1">
        <span className="flex items-center gap-1 text-muted-foreground">
          {!goal.write ? (
            'Read-only cycle'
          ) : goal.reviewBuilders ? (
            <>
              <ShieldCheck className="size-3" />
              Builder approval required
            </>
          ) : (
            'Builder can edit this checkout'
          )}
        </span>
        <Button size="xs" variant="secondary" disabled={disabled} onClick={resume}>
          <RotateCcw />
          {state.phase === 'sending'
            ? 'Submitting…'
            : uncertain
              ? 'Retry submission'
              : 'Resume with cycle ' + (goal.cycle + 1) + ' of ' + goal.budget}
        </Button>
      </div>
    </section>
  )
}
