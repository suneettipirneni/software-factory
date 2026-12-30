import { cycleSuffix } from '../../shared/cycleLimit.ts'
import { ArrowRight, MessageSquareReply, ShieldCheck, Pencil, ChevronRight } from 'lucide-react'
import type { Goal } from '../../shared/loops'
import { repeatSlot, standard } from '../../shared/pipelines'
import { pendingRevision, reviewRevision } from '../../shared/reviewRevision'
import type { Task } from '../tasks/types'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Portrait } from '../workspace/Crew'
import type { useGoals } from './useGoals'

type Props = {
  goal: Goal
  task: Task
  control: ReturnType<typeof useGoals>
  available: boolean
  edit: () => void
  team?: { confirmed: (job: string) => void }
}

export function RevisionRequest({ goal, task, control, available, edit, team }: Props) {
  const saved = team && pendingRevision(goal)
  const revision = saved ? { phase: 'ready' as const, request: saved } : reviewRevision(goal, task)
  const pipeline = goal.pipeline ?? standard
  const steps = pipeline.steps.slice(repeatSlot(goal.pipeline))
  const gated = goal.reviewBuilders && steps.some((s) => s.role === 'Builder')
  const access = gated
    ? 'Builder approval required'
    : goal.write
      ? 'Builder can edit this checkout'
      : 'Read only'
  const active = control.goals.some((g) => g.status === 'running')
  return (
    <section
      aria-label="Revision handoff"
      className="grid min-w-0 grid-cols-1 gap-2.5 rounded-lg border border-amber-300/20 bg-amber-300/[.035] p-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <MessageSquareReply className="size-4 text-amber-300" />
        <strong>Revision handoff</strong>
        {revision.phase === 'ready' && (
          <Badge variant="outline">
            Cycle {saved?.cycle ?? goal.cycle + 1}
            {cycleSuffix(goal.budget)}
          </Badge>
        )}
        {!saved && (
          <Button
            className="ml-auto"
            variant="ghost"
            size="xs"
            onClick={edit}
            disabled={control.busy}
          >
            <Pencil />
            Edit review
          </Button>
        )}
      </div>
      {revision.phase === 'unavailable' ? (
        <span>{revision.reason}</span>
      ) : (
        <>
          <div className="scroll-fade-y max-h-44 overflow-y-auto rounded-md border bg-background/60 p-2.5 text-[13px] whitespace-pre-wrap wrap-anywhere">
            {revision.request.guidance}
          </div>
          {!team && (
            <div
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
              aria-label="Next assignments"
            >
              {steps.map((step, i) => (
                <span key={i} className="inline-flex max-w-full items-center gap-1.5">
                  {i > 0 && <ChevronRight aria-hidden className="size-3 text-muted-foreground" />}
                  <Portrait name={step.role} />
                  <span className="truncate">{'name' in step ? String(step.name) : step.role}</span>
                </span>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5" />
              {access}
            </span>
            <Button
              size="sm"
              disabled={control.busy || !available || active}
              onClick={async () => {
                if (await control.load(revision.request)) team?.confirmed(revision.request.job)
              }}
            >
              {saved ? 'Resume revision' : gated ? 'Prepare revision' : 'Start revision'}
              <ArrowRight />
            </Button>
          </div>
          <span className="text-xs text-muted-foreground">
            {active
              ? 'Wait for the running goal to finish.'
              : !available
                ? 'Reconnect Codex to continue.'
                : saved
                  ? 'Already saved in #goals. Resume uses the original request.'
                  : 'Posts to #goals. Each later review must include evidence for this request.'}
          </span>
        </>
      )}
    </section>
  )
}
