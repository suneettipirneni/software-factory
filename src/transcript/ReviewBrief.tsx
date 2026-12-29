import { ArrowUpRight, ListRestart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
} from '@/components/ui/trace'
import { sessionCode } from '../../shared/sessionCode'
import type { Goal } from '../../shared/loops'
import type { Task } from '../tasks/types'
import { recheckFor } from '../team/criterionHistory'

export function ReviewBrief({
  task,
  tasks,
  goals,
  openTask,
}: {
  task: Task
  tasks: Task[]
  goals: Goal[]
  openTask: (id: number) => void
}) {
  const brief = recheckFor(task, goals, tasks)
  if (!brief) return null
  const { reviewer, cycle, transcript, gaps } = brief
  function gap({ number, text, reason }: (typeof gaps)[number]) {
    return (
      <div key={number} className="min-w-0 wrap-anywhere">
        <span className="font-medium text-foreground">
          #{number} · {text}
        </span>
        <p className="mt-0.5 text-muted-foreground">{reason}</p>
      </div>
    )
  }
  return (
    <section
      aria-label="Review feedback in this brief"
      className="grid min-w-0 gap-1.5 rounded-lg border bg-card px-3 py-2 text-xs"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <ListRestart className="size-3.5 shrink-0 text-amber-400" />
        <strong className="min-w-0 wrap-anywhere">
          From {reviewer} · Cycle {cycle}
        </strong>
        {transcript && (
          <Button
            variant="link"
            size="xs"
            className="ml-auto"
            onClick={() => openTask(transcript.id)}
          >
            Review {sessionCode(transcript.id)}
            <ArrowUpRight />
          </Button>
        )}
      </div>
      {gap(gaps[0])}
      {gaps.length > 1 && (
        <Trace>
          <TraceCollapsible>
            <TraceCollapsibleTrigger>{gaps.length - 1} more to check</TraceCollapsibleTrigger>
            <TraceCollapsibleContent className="grid gap-2">
              {gaps.slice(1).map(gap)}
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      )}
    </section>
  )
}
