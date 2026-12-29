import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useState } from 'react'
import {
  ChevronDown,
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  CircleAlert,
  Columns2,
  RotateCcw,
} from 'lucide-react'
import type { Goal, Step } from '../../shared/loops'
import {
  revisionChecks,
  acceptanceChecks,
  pendingSuites,
  type Criterion,
} from '../../shared/rechecks'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Choice } from '../ui'
import type { Task } from '../tasks/types'
import { Portrait } from '../workspace/Crew'
import './acceptance.css'

type Props = { goal: Goal; tasks: Task[]; inspect: (task: Task) => void }
type View = { phase: 'latest' } | { phase: 'compare'; job: string }

function Evidence({ row }: { row?: Criterion }) {
  const Icon = row?.state === 'pass' ? CheckCircle2 : row ? CircleAlert : CircleDashed
  const label =
    row?.state === 'pass'
      ? 'Passed'
      : row?.state === 'fail'
        ? 'Failed'
        : row
          ? 'Missing evidence'
          : 'Awaiting review'
  return (
    <div className="criterion-result" data-result={row?.state}>
      <span>
        <Icon aria-hidden />
        {label}
      </span>
      {row && row.state !== 'missing' && <div> · {row.evidence}</div>}
    </div>
  )
}

export function AcceptanceProgress({ goal, tasks, inspect }: Props) {
  const [view, select] = useState<View>({ phase: 'latest' })
  const reviews = goal.steps.filter(
    (s) => s.role === 'Reviewer' && s.outcome === 'completed' && s.criteria,
  )
  const review = reviews.at(-1)
  const earlier = reviews.slice(0, -1).reverse()
  const before = view.phase === 'compare' ? earlier.find((s) => s.job === view.job) : undefined
  const revisions = revisionChecks(goal)
  const checks = acceptanceChecks(goal)
  const suites = pendingSuites(goal)
  const passed = review?.criteria?.filter((r) => r.state === 'pass').length ?? 0
  const title = (step: Step) => 'Cycle ' + step.cycle
  function reviewer(step: Step) {
    const task = tasks.find(
      (t) => t.repo === goal.repo && t.goal === goal.id && t.id === step.id && t.job === step.job,
    )
    return (
      <Button
        variant="ghost"
        size="xs"
        className="max-w-full"
        disabled={!task}
        aria-label={'Open ' + title(step) + ' reviewer transcript'}
        onClick={() => task && inspect(task)}
      >
        <Portrait name="Reviewer" />
        <span className="truncate">
          {step.agent || step.role} · {title(step)}
        </span>
        {task && <ArrowUpRight />}
      </Button>
    )
  }
  return (
    <section aria-label="Acceptance evidence" className="acceptance-progress">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-sm">Acceptance criteria</strong>
          {review && (
            <Badge variant="secondary">
              {passed}/{checks.length} passed
            </Badge>
          )}
        </div>
        {earlier.length > 0 && (
          <div className="flex items-center gap-1.5">
            {before && earlier.length > 1 && (
              <Choice
                label="Compare with"
                options={earlier.map(title)}
                value={title(before)}
                onChange={(name) => {
                  const step = earlier.find((s) => title(s) === name)
                  if (step) select({ phase: 'compare', job: step.job })
                }}
              />
            )}
            <Button
              variant={before ? 'secondary' : 'outline'}
              size="xs"
              aria-pressed={!!before}
              onClick={() =>
                select(before ? { phase: 'latest' } : { phase: 'compare', job: earlier[0].job })
              }
            >
              <Columns2 />
              Compare cycles
            </Button>
          </div>
        )}
      </div>
      <div className="criterion-grid" data-compare={!!before}>
        {review && (
          <div className="criterion-head">
            <span>
              {review.cycle === goal.cycle ? 'Review' : 'Previous review'} · {title(review)}
            </span>
            <div className="criterion-columns">
              {before && reviewer(before)}
              {reviewer(review)}
            </div>
          </div>
        )}
        {checks.map((text, i) => {
          const revision = revisions[i - goal.checks.length]
          const result = review?.criteria?.[i]
          const prior = before?.criteria?.[i]
          const fixed = prior?.state === 'fail' && result?.state === 'pass'
          const regressed = prior?.state === 'pass' && result?.state === 'fail'
          return (
            <div key={i} className="criterion-row">
              <div className="flex items-baseline gap-2">
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {String(i + 1).padStart(2, '0')}
                </span>
                {revision && !revision.required ? (
                  <Collapsible className="min-w-0">
                    <CollapsibleTrigger className="group flex items-center gap-1 text-left text-primary hover:underline">
                      {text}
                      <ChevronDown className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="scroll-fade-y mt-2 max-h-44 overflow-auto border-l-2 border-amber-300/40 pl-2 text-xs whitespace-pre-wrap text-muted-foreground">
                        {goal.feedback[revision.index]}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                ) : (
                  <span>{text}</span>
                )}
                {(fixed || regressed) && (
                  <span
                    className={
                      fixed
                        ? 'shrink-0 text-xs text-emerald-300'
                        : 'shrink-0 text-xs text-amber-300'
                    }
                  >
                    {fixed ? 'Fixed' : 'Regressed'}
                  </span>
                )}
              </div>
              <div className="criterion-columns">
                {before && (
                  <div>
                    <small>{title(before)}</small>
                    {revision && !prior ? (
                      <span className="text-xs text-muted-foreground">Requested later</span>
                    ) : (
                      <Evidence row={prior} />
                    )}
                  </div>
                )}
                <div>
                  {before && review && <small>{title(review)}</small>}
                  <Evidence row={result} />
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {!!suites.length && (
        <div className="rounded-md border border-amber-400/25 bg-amber-400/5 px-3 py-2 text-xs">
          <strong className="flex items-center gap-2 text-amber-300">
            <RotateCcw className="size-3.5" />
            Passing rerun required
          </strong>
          {suites.map(({ command, slot, cycle }) => (
            <div key={slot + ':' + command} className="mt-2 min-w-0 wrap-anywhere">
              <span className="text-muted-foreground">
                {goal.pipeline?.steps[slot]?.name || 'Tester'} · Cycle {cycle}
              </span>
              <code className="block whitespace-pre-wrap">{command}</code>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
