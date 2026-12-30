import { ArrowUpRight, CircleCheck, CircleAlert, History } from 'lucide-react'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
} from '@/components/ui/trace'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { Goal } from '../../shared/loops'
import type { Task } from '../tasks/types'
import { sessionCode } from '../../shared/sessionCode'
import { reviewTrail } from './criterionHistory'

const labels = {
  fixed: 'Fixed',
  failed: 'Failed',
  regressed: 'Regressed',
  missing: 'Missing evidence',
  late: 'Late check',
  pending: 'Awaiting review',
}
type Props = { goal: Goal; tasks: Task[]; show: (t: Task, tab: string) => void }
export function ReviewTrail({ goal, tasks, show }: Props) {
  const rows = reviewTrail(goal, tasks)
  if (!rows.length) return null
  const fixed = rows.filter((r) => r.phase === 'fixed').length
  function link({ task, name, id }: { task?: Task; name: string; id: number }) {
    const nameplate = name + ' · ' + sessionCode(id)
    return task ? (
      <Button
        key={id}
        size="xs"
        variant="ghost"
        className="max-w-full text-primary"
        onClick={() => show(task, 'Transcript')}
      >
        <span className="truncate">{nameplate}</span>
        <ArrowUpRight />
      </Button>
    ) : (
      <span key={id} className="wrap-anywhere">
        {nameplate}
      </span>
    )
  }
  return (
    <Trace className="min-w-0 text-xs">
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <History className="size-3.5" />
          Review history · {fixed} of {rows.length} resolved
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="grid gap-3">
          {rows.map((row) => (
            <section
              key={row.number}
              aria-label={'Criterion ' + row.number + ' history'}
              className="min-w-0 space-y-1.5"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className={row.phase === 'fixed' ? 'text-emerald-400' : 'text-amber-300'}
                >
                  #{row.number} · {labels[row.phase]}
                </Badge>
                <span className="font-medium text-foreground wrap-anywhere">{row.text}</span>
              </div>
              {row.reviews.map((review) => (
                <div key={review.id} className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1">
                    {review.attempt === 'held' || review.attempt === 'superseded' ? (
                      <History className="size-3.5 text-muted-foreground" />
                    ) : review.result.state === 'pass' ? (
                      <CircleCheck className="size-3.5 text-emerald-400" />
                    ) : (
                      <CircleAlert className="size-3.5 text-amber-300" />
                    )}
                    <span>
                      {review.attempt === 'recheck' ? 'Recheck · ' : ''}Cycle {review.cycle} ·{' '}
                      {review.attempt === 'superseded'
                        ? 'Superseded'
                        : review.attempt === 'held'
                          ? 'On hold'
                          : review.result.state === 'pass'
                            ? 'Passed'
                            : review.result.state === 'fail'
                              ? 'Failed'
                              : review.result.state === 'late'
                                ? 'Added during review'
                                : 'No evidence'}
                    </span>
                    {link(review)}
                  </div>
                  {'evidence' in review.result && (
                    <p className="whitespace-pre-wrap wrap-anywhere">{review.result.evidence}</p>
                  )}
                  {!!review.briefs.length && (
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <span>Included in</span>
                      {review.briefs.map(link)}
                    </div>
                  )}
                </div>
              ))}
            </section>
          ))}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
