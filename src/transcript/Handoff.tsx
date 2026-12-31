import { ArrowUpRight } from 'lucide-react'
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
} from '@/components/ui/trace'
import { Button } from '@/components/ui/button'
import { HandoffLine } from '@/components/ui/handoff-line'
import { sessionCode } from '../../shared/sessionCode'
import { directionLabel, type Assignment } from '../goals/assignment'
import type { Task } from '../tasks/types'
import { handoffSource } from '../team/handoffView'

export function Handoff({
  task,
  tasks,
  assignment,
  openTask,
}: {
  task: Task
  tasks: Task[]
  assignment?: Assignment
  openTask: (id: number) => void
}) {
  const handoff = task.handoff
  if (!handoff) return null
  const nextId = assignment?.next?.id
  const origin = assignment?.origin
  const source = handoffSource(task, assignment, tasks)
  const direction = origin && 'text' in origin ? origin : undefined
  const label = direction ? directionLabel[direction.kind] : task.goal ? 'Goal' : 'Topic'
  const text = direction?.text ?? handoff.topic
  const long = text.length > 140 || text.split('\n').length > 3
  return (
    <section
      aria-label="Session handoff"
      className="handoff grid min-w-0 grid-cols-1 gap-1.5 border-l-2 border-primary/50 py-1 pl-3 text-xs wrap-anywhere"
    >
      <HandoffLine
        from={origin?.from ?? handoff.from}
        to={task.profile || assignment?.role || task.agent}
        context={
          '#' +
          handoff.channel +
          ' · Turn ' +
          handoff.turn +
          (assignment?.unlimited || handoff.limit === null ? '' : '/' + handoff.limit)
        }
      >
        {source.phase === 'linked' && (
          <Button
            className="ml-auto h-5 max-w-full px-1 font-mono text-[11px] text-primary"
            variant="ghost"
            size="xs"
            aria-label={'Open ' + sessionCode(source.id)}
            title="View previous transcript"
            onClick={() => openTask(source.id)}
          >
            {sessionCode(source.id)} <ArrowUpRight />
          </Button>
        )}
      </HandoffLine>
      {text && (
        <section aria-label={label} className="flex min-w-0 items-baseline gap-2">
          <strong className="max-w-[40%] shrink-0 font-medium text-muted-foreground">
            {label}
          </strong>
          {long ? (
            <TraceCollapsible key={task.job} className="min-w-0 flex-1 text-[13px] leading-5">
              <TraceCollapsibleTrigger
                aria-label={'Full ' + label.toLowerCase()}
                className="group/context text-foreground"
              >
                <span className="truncate group-aria-expanded/context:hidden">{text}</span>
                <span className="hidden text-primary group-aria-expanded/context:inline">
                  Show less
                </span>
              </TraceCollapsibleTrigger>
              <TraceCollapsibleContent>
                <p
                  tabIndex={0}
                  className="scroll-fade-y max-h-36 overflow-y-auto whitespace-pre-wrap"
                >
                  {text}
                </p>
              </TraceCollapsibleContent>
            </TraceCollapsible>
          ) : (
            <p className="text-[13px] leading-5 whitespace-pre-wrap">{text}</p>
          )}
        </section>
      )}
      {assignment?.evidence && (
        <span className="text-muted-foreground">Previous turn · {assignment.evidence}</span>
      )}
      {assignment?.next &&
        (nextId ? (
          <Button
            size="xs"
            variant="ghost"
            className="h-auto w-fit max-w-full justify-start px-0 text-primary"
            onClick={() => openTask(nextId)}
          >
            <span className="truncate">Next · {assignment.next.name}</span>
            <span className="font-mono">{sessionCode(nextId)}</span>
            <ArrowUpRight />
          </Button>
        ) : (
          <span className="text-muted-foreground">
            Next · {assignment.next.name} · Session unavailable
          </span>
        ))}
      {source.phase === 'unavailable' && (
        <span className="text-muted-foreground">
          Recorded handoff · Previous session unavailable
        </span>
      )}
    </section>
  )
}
