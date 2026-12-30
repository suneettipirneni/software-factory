import { ArrowUpRight, CircleAlert, CircleCheck, History, Clock3 } from 'lucide-react'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
} from '@/components/ui/trace'
import { Button } from '@/components/ui/button'
import { sessionCode } from '../../shared/sessionCode'
import { checkHistory } from './checkAttempts'
import type { Goal } from '../../shared/loops'
import type { Task } from '../tasks/types'
import type { GuideDisplay } from './goalGuides'

type Props = {
  guide: GuideDisplay
  repo: string
  goals: Goal[]
  tasks: Task[]
  show: (task: Task, tab: string) => void
}
const labels = {
  pass: 'Passed',
  fail: 'Failed',
  missing: 'Missing evidence',
  late: 'Received during review',
}

export function CheckHistory({ guide, repo, goals, tasks, show }: Props) {
  if (!guide.reference) return null
  const attempts = checkHistory(goals, repo, guide.reference, guide.text, tasks)
  if (!attempts.length) return null
  return (
    <Trace className="mt-1.5 text-xs">
      <TraceCollapsible>
        <TraceCollapsibleTrigger className="py-0.5">
          <History className="size-3.5" /> Review evidence
          <span className="tabular-nums">
            · {attempts.length} {attempts.length === 1 ? 'review' : 'reviews'}
          </span>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="grid gap-3">
          {attempts.map(({ cycle, id, reviewer, result, transcript, attempt }) => {
            const retired = attempt === 'held' || attempt === 'superseded'
            const Icon = retired
              ? History
              : result.state === 'pass'
                ? CircleCheck
                : result.state === 'late'
                  ? Clock3
                  : CircleAlert
            return (
              <div key={id} className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="inline-flex items-center gap-1 text-foreground">
                    <Icon
                      className={
                        retired
                          ? 'size-3.5 text-muted-foreground'
                          : result.state === 'pass'
                            ? 'size-3.5 text-emerald-300'
                            : 'size-3.5 text-amber-300'
                      }
                    />
                    {retired
                      ? attempt === 'held'
                        ? 'On hold'
                        : 'Superseded'
                      : labels[result.state]}
                  </span>
                  <span>
                    Cycle {cycle}
                    {attempt === 'recheck' ? ' · Recheck' : ''}
                  </span>
                  {transcript ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="max-w-full text-primary"
                      aria-label={'Open cycle ' + cycle + ' Reviewer ' + sessionCode(id)}
                      onClick={() => show(transcript, 'Transcript')}
                    >
                      <span className="truncate">
                        {reviewer} · {sessionCode(id)}
                      </span>
                      <ArrowUpRight />
                    </Button>
                  ) : (
                    <span className="wrap-anywhere">
                      {reviewer} · {sessionCode(id)}
                    </span>
                  )}
                </div>
                <div className="mt-1 whitespace-pre-wrap wrap-anywhere">
                  {result.state === 'late'
                    ? 'This check arrived after the Reviewer started. It needs a fresh review.'
                    : result.state === 'missing'
                      ? 'The Reviewer supplied no valid evidence for this check.'
                      : result.evidence}
                </div>
              </div>
            )
          })}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
