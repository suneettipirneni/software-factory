import { ArrowUpRight, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { Goal } from '../../shared/loops'
import { pendingSuites } from '../../shared/rechecks'
import { transcriptFor } from '../team/checkAttempts'
import type { Task } from '../tasks/types'

type Props = { goal: Goal; tasks: Task[]; inspect: (task: Task, tab: 'Commands') => void }

export function RequiredReruns({ goal, tasks, inspect }: Props) {
  const suites = pendingSuites(goal)
  if (!suites.length) return null
  function source(attempt: (typeof suites)[number]['failure'], label: string) {
    const steps = goal.steps.filter((s) => s.id === attempt.id || s.job === attempt.job)
    const step = steps[0]
    const task =
      steps.length === 1 &&
      (step.role === 'Tester' ||
        (label === 'Failure' && (step.role === 'Builder' || step.role === 'Reviewer'))) &&
      step.job === attempt.job &&
      step.id === attempt.id &&
      transcriptFor(goal, step, tasks)
    const caption = label + ' · Cycle ' + attempt.cycle
    return task ? (
      <Button size="xs" variant="outline" onClick={() => inspect(task, 'Commands')}>
        {caption}
        <ArrowUpRight />
      </Button>
    ) : (
      <span className="text-muted-foreground">{caption}</span>
    )
  }
  return (
    <section
      aria-label="Pending test reruns"
      className="min-w-0 rounded-lg border border-amber-400/25 bg-amber-400/5 text-xs"
    >
      <header className="flex items-center gap-2 px-3 py-2 text-amber-300">
        <RotateCcw className="size-3.5" />
        <strong>Passing rerun required</strong>
        <Badge variant="outline">{suites.length}</Badge>
      </header>
      {suites.map(({ command, slot, failure, incomplete, missing, cases, overflow }) => (
        <div
          key={slot + ':' + command}
          className="grid min-w-0 gap-2 border-t border-amber-400/15 px-3 py-2.5 wrap-anywhere"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">{failure.agent}</span>
            <code className="mr-auto min-w-0 whitespace-pre-wrap text-muted-foreground">
              {command}
            </code>
            {source(failure, 'Failure')}
            {incomplete && source(incomplete, 'Incomplete rerun')}
          </div>
          {overflow ? (
            <p>
              Too many named failures for automatic verification. Inspect the failed suite before
              starting a new goal.
            </p>
          ) : cases?.length ? (
            <div className="grid gap-1.5 border-l-2 border-amber-400/40 pl-2">
              <strong>
                {missing?.length ? 'Missing from the passing rerun' : 'Must pass together'}
              </strong>
              <ul
                className="scroll-fade-y max-h-32 space-y-1 overflow-y-auto"
                aria-label="Required named tests"
              >
                {(missing ?? cases).map((name) => (
                  <li key={name} className="font-mono">
                    {name}
                  </li>
                ))}
              </ul>
              {missing?.length ? (
                <p className="text-muted-foreground">
                  Rerun the original suite with{' '}
                  {cases.length === 1 ? 'this test' : 'all ' + cases.length + ' required tests'}{' '}
                  enabled. Skipped or renamed tests don’t count.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ))}
    </section>
  )
}
