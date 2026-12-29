import { ArrowRight, ArrowUpRight, CornerDownRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { sessionCode } from '../../shared/sessionCode'
import { directionLabel, type Assignment } from '../goals/assignment'
import type { Task } from '../tasks/types'

export function Handoff({
  task,
  assignment,
  openTask,
}: {
  task: Task
  assignment?: Assignment
  openTask: (id: number) => void
}) {
  const handoff = task.handoff
  if (!handoff) return null
  const origin = assignment?.origin
  const from = origin?.from ?? handoff.from
  const previous = assignment ? assignment.previous : handoff.previous
  return (
    <section
      aria-label="Session handoff"
      className="handoff grid min-w-0 gap-1 rounded-lg border bg-card px-3 py-2 text-xs wrap-anywhere"
    >
      <header className="flex flex-wrap items-center gap-x-1.5 gap-y-1 font-medium">
        <CornerDownRight className="size-3.5 text-primary" />
        <span>
          <span className="sr-only">Handed off by </span>
          {from}
        </span>
        <ArrowRight className="size-3.5 text-muted-foreground" />
        <span>{task.profile}</span>
        {previous && (
          <Button
            className="ml-auto h-5 max-w-full px-1 font-mono text-[11px] text-primary"
            variant="ghost"
            size="xs"
            aria-label={'Open ' + sessionCode(previous)}
            onClick={() => openTask(previous)}
          >
            {sessionCode(previous)} <ArrowUpRight />
          </Button>
        )}
      </header>
      <span className="text-muted-foreground">
        #{handoff.channel} · Turn {handoff.turn}/{handoff.limit}
      </span>
      {origin && 'text' in origin && (
        <section
          className="mt-1 border-l-2 border-primary/50 pl-2"
          aria-label={directionLabel[origin.kind]}
        >
          <strong className="font-medium text-primary">{directionLabel[origin.kind]}</strong>
          <p className="scroll-fade-y mt-0.5 max-h-36 overflow-y-auto text-[13px] leading-5 whitespace-pre-wrap">
            {origin.text}
          </p>
        </section>
      )}
    </section>
  )
}
