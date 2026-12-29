import { useState } from 'react'
import { ArrowUpRight, Check, CircleAlert, Clock3, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { questionStatus, type Goal, type Step } from '../../shared/loops'
import type { Task } from '../tasks/types'
import { Choice } from '../ui'
import { Portrait } from '../workspace/Crew'
import { currentWork } from '../tasks/activity'
import { sessionCode } from '../../shared/sessionCode'

type Props = { goal: Goal; tasks: Task[]; inspect: (t: Task) => void }
type Selection = { phase: 'latest' } | { phase: 'history'; cycle: number }
export function stepStatus(s: Step) {
  if (s.blockerId) return 'question'
  if (!s.outcome) return 'pending'
  if (s.outcome !== 'completed') return 'interrupted'
  if (s.gate?.state === 'met' && s.failed === 1) return 'baseline'
  if (
    s.verification?.state === 'incomplete' ||
    s.verification?.state === 'missing' ||
    s.verification?.state === 'failed' ||
    s.failed ||
    s.trial?.state === 'rejected'
  )
    return 'revise'
  return 'complete'
}
export function CycleCrew({ goal, tasks, inspect }: Props) {
  const [selection, set] = useState<Selection>({ phase: 'latest' })
  const cycle = selection.phase === 'latest' ? goal.cycle : selection.cycle
  const turns = goal.steps.filter((s) => s.cycle === cycle)
  if (!goal.steps.length) return null
  return (
    <section aria-label="Cycle sessions" className="cycle-crew">
      {goal.cycle > 1 && (
        <Choice
          label="Session cycle"
          options={Array.from({ length: goal.cycle }, (_, i) => 'Cycle ' + (i + 1))}
          value={'Cycle ' + cycle}
          onChange={(value) => {
            const selected = Number(value.split(' ')[1])
            set(
              selected === goal.cycle ? { phase: 'latest' } : { phase: 'history', cycle: selected },
            )
          }}
        />
      )}
      <div className="cycle-crew-list scroll-fade-x">
        {turns.map((step) => {
          const task = tasks.find(
            (t) =>
              t.repo === goal.repo && t.goal === goal.id && t.id === step.id && t.job === step.job,
          )
          const state = stepStatus(step)
          const live = state === 'pending' && task?.following
          const Status =
            state === 'complete' || questionStatus(goal, step) === 'Answered'
              ? Check
              : state === 'revise'
                ? RotateCcw
                : state === 'interrupted'
                  ? CircleAlert
                  : Clock3
          const detail =
            questionStatus(goal, step) ??
            (live
              ? currentWork(task).label
              : state === 'baseline'
                ? 'Reproduced'
                : state === 'revise'
                  ? 'Needs revision'
                  : state === 'interrupted'
                    ? step.outcome
                    : state === 'pending'
                      ? 'Pending'
                      : step.commands.length + ' command' + (step.commands.length === 1 ? '' : 's'))
          return (
            <Button
              key={step.job}
              size="sm"
              variant="ghost"
              disabled={!task}
              onClick={() => task && inspect(task)}
              title={sessionCode(step.id) + ' · ' + detail}
              data-phase={live ? 'running' : state}
            >
              <Portrait name={step.role} />
              <span className="grid min-w-0 gap-0.5 text-left">
                <span className="truncate pr-4">{step.agent || step.role}</span>
                <span className="flex min-w-0 items-center gap-1 text-xs font-normal text-muted-foreground">
                  <Status aria-hidden className="size-3" />
                  <span className="truncate">{detail}</span>
                </span>
              </span>
              <ArrowUpRight className="crew-link ml-auto size-3.5" />
            </Button>
          )
        })}
        {!turns.length && (
          <span className="px-2 text-xs text-muted-foreground">
            {goal.proposal ? 'Waiting for Builder approval' : 'Preparing this cycle'}
          </span>
        )}
      </div>
    </section>
  )
}
