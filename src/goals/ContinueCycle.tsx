import { cycleSuffix } from '../../shared/cycleLimit.ts'
import { useState, type ReactNode } from 'react'
import { ArrowRight, ChevronDown, RotateCcw, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Textarea } from '@/components/ui/textarea'
import { goalTransition, type Goal } from '../../shared/loops'
import { repeatSlot, standard } from '../../shared/pipelines'
import { Portrait } from '../workspace/Crew'
import type { useGoals } from './useGoals'

type Submission =
  { phase: 'editing' } | { phase: 'sending' | 'uncertain'; text: string; receipt: string }

type Turn = {
  goal: Goal
  job: string
  control: ReturnType<typeof useGoals>
}
type Context = {
  draft: string
  from?: { repo: string; channel: string; root: string }
  sent: (text: string) => void
}

function CyclePreview({ goal, children }: { goal: Goal; children: ReactNode }) {
  const start = repeatSlot(goal.pipeline)
  const stages = (goal.pipeline ?? standard).steps.slice(start)
  return (
    <Collapsible className="overflow-hidden rounded-lg border bg-card">
      <CollapsibleTrigger className="group flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left text-xs">
        <RotateCcw className="size-3.5 text-primary" />
        <strong>Guide one more cycle</strong>
        <span className="text-muted-foreground">
          Cycle {goal.cycle + 1} · {stages.length} scheduled turns
        </span>
        <ChevronDown className="ml-auto size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-wrap items-center gap-2 px-3 pb-2 text-xs">
          {stages.map((s, i) => (
            <span key={i} className="inline-flex min-w-0 items-center gap-1.5">
              {i > 0 && <ArrowRight className="size-3 text-muted-foreground" />}
              <Portrait name={s.role} />
              <span className="truncate">{goal.pipeline?.steps[start + i]?.name ?? s.role}</span>
            </span>
          ))}
        </div>
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function ContinueCycle({
  goal,
  job,
  control,
  available = true,
  draft,
  from,
  sent,
}: Turn & Partial<Context> & { available?: boolean }) {
  const [state, set] = useState<Submission>({ phase: 'editing' })
  const [input, edit] = useState('')
  const extension = !!goalTransition(goal, 'extend-cycle')
  if (!extension && !goalTransition(goal, 'retry-stall')) return null
  const text = (draft ?? input).trim()
  const uncertain = state.phase === 'uncertain' && state.text === text
  const occupied = control.goals.some((g) => g.id !== goal.id && g.status === 'running')
  const busy = control.busy || state.phase === 'sending'
  const disabled = !available || occupied || busy || !text || text.length > 4000
  const next = goal.pipeline?.steps[repeatSlot(goal.pipeline)]
  async function resume() {
    if (disabled) return
    const receipt = uncertain ? state.receipt : crypto.randomUUID()
    set({ phase: 'sending', receipt, text })
    const request = { id: goal.id, job, receipt, guidance: text, from }
    const ok = await control.load(
      extension && goal.budget !== null
        ? { ...request, action: 'extend-cycle', budget: goal.budget }
        : { ...request, action: 'retry-stall' },
    )
    if (ok) sent?.(text)
    else set({ phase: 'uncertain', receipt, text })
  }
  const cycle = goal.cycle + 1
  const hint = !available
    ? 'Open the connected checkout to continue.'
    : occupied
      ? 'Wait for the active delivery to finish.'
      : uncertain
        ? 'Retry unconfirmed. Check the thread before trying again.'
        : text.length > 4000
          ? 'Shorten guidance to 4,000 characters.'
          : draft === undefined
            ? 'Keeps the same team, checks and outstanding failures. Stops at the next review.'
            : extension
              ? 'Post only adds a reply. Adding a cycle sends your instructions to the team.'
              : 'Resume sends your guidance. Post only adds a reply.'
  const form = (
    <section
      aria-label={extension ? 'Extend delivery' : 'Retry paused delivery'}
      className="flex min-w-0 flex-wrap items-center gap-2 border-t border-amber-400/25 bg-amber-400/5 px-3 py-2 text-xs"
    >
      {draft === undefined && (
        <Textarea
          aria-label="Instructions for next cycle"
          placeholder="What should the team try differently?"
          value={input}
          onChange={(e) => edit(e.target.value)}
          disabled={busy || !available}
          maxLength={4000}
          className="min-h-14 basis-full"
        />
      )}
      <div className="min-w-0 flex-1 basis-52">
        <strong className="wrap-anywhere">
          Cycle {goal.cycle} {extension ? 'needs changes' : 'paused'} ·{' '}
          {next?.name || next?.role || 'Builder'} is next
        </strong>
        <div role="status" className="mt-1 text-muted-foreground">
          {hint}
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
              : extension
                ? 'Add cycle ' + cycle
                : 'Resume with cycle ' + cycle + cycleSuffix(goal.budget)}
        </Button>
      </div>
    </section>
  )
  return draft === undefined ? <CyclePreview goal={goal}>{form}</CyclePreview> : form
}
