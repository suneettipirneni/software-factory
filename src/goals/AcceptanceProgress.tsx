import { ArtifactFile } from '../transcript/ArtifactFile'
import { correctionFor } from '../transcript/demoFeedback'
import { reviewAttempt, reviewTitle, transcriptFor } from '../team/checkAttempts'
import { RequiredReruns } from './RequiredReruns'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useState } from 'react'
import {
  ChevronDown,
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  CircleAlert,
  Columns2,
  History,
} from 'lucide-react'
import type { Goal, Step } from '../../shared/loops'
import { revisionChecks, acceptanceChecks, type Criterion } from '../../shared/rechecks'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Choice } from '../ui'
import type { Task } from '../tasks/types'
import { Portrait } from '../workspace/Crew'
import './acceptance.css'

type Props = {
  goal: Goal
  tasks: Task[]
  inspect: (task: Task, tab?: 'Transcript' | 'Commands') => void
}
type View = { phase: 'latest' } | { phase: 'compare'; job: string }

function Evidence({ row, historical }: { row?: Criterion; historical?: boolean }) {
  const Icon = historical
    ? History
    : row?.state === 'pass'
      ? CheckCircle2
      : row
        ? CircleAlert
        : CircleDashed
  const label =
    row?.state === 'pass'
      ? historical
        ? 'Earlier pass'
        : 'Passed'
      : row?.state === 'fail'
        ? 'Failed'
        : row
          ? 'Missing evidence'
          : 'Awaiting review'
  return (
    <div className="criterion-result" data-result={historical ? undefined : row?.state}>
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
  const last = reviews.at(-1)
  const attempt = last && reviewAttempt(goal, last)
  const review = attempt === 'superseded' || attempt === 'held' ? undefined : last
  const earlier = (review ? reviews.slice(0, -1) : reviews.slice()).reverse()
  const before = view.phase === 'compare' ? earlier.find((s) => s.job === view.job) : undefined
  const previousAttempt = before && reviewAttempt(goal, before)
  const revisions = revisionChecks(goal)
  const checks = acceptanceChecks(goal)
  const passed = review?.criteria?.filter((r) => r.state === 'pass').length ?? 0
  const title = (step: Step) => reviewTitle(goal, step)
  function reviewer(step: Step) {
    const task = transcriptFor(goal, step, tasks)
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
          {!review && last && (
            <Badge variant="outline">
              {attempt === 'held' ? 'Verification on hold' : 'Awaiting fresh evidence'}
            </Badge>
          )}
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
              {review ? 'Compare cycles' : 'Earlier evidence'}
            </Button>
          </div>
        )}
      </div>
      <div className="criterion-grid" data-compare={!!before}>
        {(review || before) && (
          <div className="criterion-head">
            <span>
              {review
                ? (review.cycle === goal.cycle ? 'Review' : 'Previous review') +
                  ' · ' +
                  title(review)
                : 'Previous result'}
            </span>
            <div className="criterion-columns">
              {before && reviewer(before)}
              {review ? reviewer(review) : <span>Current checkout</span>}
            </div>
          </div>
        )}
        {checks.map((text, i) => {
          const revision = revisions[i - goal.checks.length]
          const correction = correctionFor(goal, i, text, tasks)
          const moment = correction?.moment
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
                {correction ? (
                  <Collapsible className="min-w-0">
                    <CollapsibleTrigger className="group flex items-center gap-1 text-left text-primary hover:underline">
                      {text}
                      <ChevronDown className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="scroll-fade-y mt-2 max-h-44 overflow-auto border-l-2 border-amber-300/40 pl-2 text-xs whitespace-pre-wrap text-muted-foreground">
                        {moment?.text ?? correction.text}
                      </div>
                      {moment && (
                        <ArtifactFile
                          key={moment.file.id}
                          task={moment.source}
                          file={moment.file}
                          context={moment.label}
                          startAt={moment.at}
                        />
                      )}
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
                      <Evidence
                        row={prior}
                        historical={previousAttempt === 'held' || previousAttempt === 'superseded'}
                      />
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
      <RequiredReruns goal={goal} tasks={tasks} inspect={inspect} />
    </section>
  )
}
