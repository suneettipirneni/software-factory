import { cycleSuffix } from '../../shared/cycleLimit.ts'
import {
  ArrowUpRight,
  Check,
  Circle,
  CircleAlert,
  CircleCheck,
  ListChecks,
  Route,
  Target,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ChangingText } from '@/components/ui/changing-text'
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
} from '@/components/ui/trace'
import { Portrait } from '../workspace/Crew'
import { sessionCode } from '../../shared/sessionCode'
import type { GoalPhase } from '../../shared/loops'
import type { Task } from '../tasks/types'
import type { threadProgress } from './threadProgress'

const labels: Record<GoalPhase, string> = {
  ready: 'Preparing',
  working: 'In progress',
  approval: 'Approval needed',
  paused: 'Paused',
  pausing: 'Pausing',
  blocked: 'Blocked',
  recovering: 'Recovering',
  review: 'In review',
  stopped: 'Stopped',
  exhausted: 'Needs changes',
}
type Props = {
  data: NonNullable<ReturnType<typeof threadProgress>>
  show: (task: Task) => void
  open: () => void
}
export function ThreadProgress({ data, show, open }: Props) {
  const { assignments, goal, progress, phase, decision, milestones, report, checks } = data
  return (
    <section aria-label="Delivery progress" className="thread-progress">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="xs" onClick={open} title="Open delivery goal">
          <Target />
          Cycle <ChangingText>{goal.cycle}</ChangingText>
          {cycleSuffix(goal.budget)}
          <ArrowUpRight />
        </Button>
        <span className="truncate text-primary">
          <ChangingText>{decision || labels[phase]}</ChangingText>
        </span>
      </div>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <Route />
          Handoffs
          <span className="ml-auto text-muted-foreground">
            {progress.checked}/{progress.testers} Tester checks
          </span>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <ol>
            {assignments.map(({ step, task, live, result }) => {
              const name = step.agent || step.role
              const label = live ? 'Working' : result.label
              return (
                <li key={step.job}>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="thread-stage"
                    data-phase={live ? 'working' : result.phase}
                    aria-label={name + ' · ' + label + ' · ' + sessionCode(step.id)}
                    disabled={!task}
                    title={
                      task ? 'View transcript · ' + sessionCode(step.id) : 'Transcript unavailable'
                    }
                    onClick={() => task && show(task)}
                  >
                    <Portrait name={step.role} />
                    <span className="truncate">{name}</span>
                    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                      {live ? (
                        <i />
                      ) : result.phase === 'complete' || result.phase === 'planned' ? (
                        <Check className="size-3 text-emerald-400" />
                      ) : null}
                      <ChangingText>{label}</ChangingText>
                    </span>
                    <ArrowUpRight className="size-3 text-muted-foreground" />
                  </Button>
                </li>
              )
            })}
          </ol>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      {!!milestones?.length && (
        <TraceCollapsible defaultOpen>
          <TraceCollapsibleTrigger>
            <ListChecks />
            Builder plan
            <span className="ml-auto text-muted-foreground">
              {milestones.filter((s) => s.status === 'completed').length}/{milestones.length}
            </span>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent>
            <ul>
              {milestones.map((m, i) => (
                <li key={i} data-state={m.status}>
                  {m.status === 'completed' ? <CircleCheck /> : <Circle />}
                  <span>
                    <span className="sr-only">{m.status} · </span>
                    {m.step}
                  </span>
                </li>
              ))}
            </ul>
          </TraceCollapsibleContent>
        </TraceCollapsible>
      )}
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <Target />
          Acceptance
          <span className="ml-auto text-muted-foreground">
            {report
              ? report.filter((r) => r.state === 'pass').length + '/' + checks.length + ' met'
              : 'Pending'}
          </span>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <ul>
            {checks.map((check, i) => {
              const state = report?.[i]?.state
              return (
                <li key={i} data-state={state}>
                  {state === 'pass' ? (
                    <CircleCheck />
                  ) : state === 'fail' ? (
                    <CircleAlert />
                  ) : (
                    <Circle />
                  )}
                  <span>
                    <span className="sr-only">{state || 'Pending'} · </span>
                    {check}
                  </span>
                </li>
              )
            })}
          </ul>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </section>
  )
}
