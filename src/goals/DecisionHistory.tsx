import { ArrowUpRight, ChevronRight, MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { goalDecisions, decisionBriefs } from '../../shared/goalDecisions'
import { sessionCode } from '../../shared/sessionCode'
import type { Goal, Step } from '../../shared/loops'
import type { Task } from '../tasks/types'

type Props = { receipt?: string; goal: Goal; tasks: Task[]; inspect: (task: Task) => void }

export function DecisionHistory({ goal, tasks, inspect, receipt }: Props) {
  const decisions = goalDecisions(goal).filter((d) => !receipt || d.guide.receipt === receipt)
  if (!decisions.length) return null
  const inline = receipt !== undefined
  const count = inline ? decisionBriefs(goal, decisions[0]).length : decisions.length
  function transcript(step: Step) {
    const candidates = tasks.filter((t) => t.id === step.id || t.job === step.job)
    const task = candidates.length === 1 ? candidates[0] : undefined
    const available =
      task &&
      !task.side &&
      task.source === 'Codex' &&
      task.repo === goal.repo &&
      task.goal === goal.id &&
      task.id === step.id &&
      task.job === step.job
    const label = (step.agent || step.role) + ' · ' + sessionCode(step.id)
    return (
      <Button
        key={step.job}
        size="xs"
        variant="outline"
        className="min-w-0 max-w-full"
        disabled={!available}
        title={available ? 'Open ' + label : 'Transcript unavailable'}
        onClick={() => available && inspect(task)}
      >
        <span className="truncate">{label}</span>
        <ArrowUpRight />
      </Button>
    )
  }
  return (
    <Collapsible
      key={receipt ?? goal.id}
      className={
        inline
          ? 'group/decisions min-w-0 mt-1'
          : 'group/decisions min-w-0 rounded-lg border bg-card'
      }
    >
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          size={inline ? 'xs' : 'sm'}
          className={inline ? 'max-w-full text-muted-foreground' : 'w-full justify-start gap-2'}
        >
          <MessagesSquare className="text-muted-foreground" />{' '}
          {inline ? 'Decision briefs' : 'Operator decisions'}
          <Badge variant="secondary">{count}</Badge>
          <ChevronRight className="ml-auto transition-transform group-data-[state=open]/decisions:rotate-90 motion-reduce:transition-none" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {decisions.toReversed().map((d) => {
          const briefs = decisionBriefs(goal, d)
          const cycles = new Map<number, Step[]>()
          for (const step of briefs)
            cycles.set(step.cycle, [...(cycles.get(step.cycle) ?? []), step])
          return (
            <section
              aria-label={'Decision for ' + sessionCode(d.step.id)}
              key={d.guide.receipt}
              className="grid min-w-0 gap-2 border-t p-3 text-xs"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-muted-foreground">
                Cycle {d.step.cycle} {transcript(d.step)}
              </div>
              <div className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                {d.question}
              </div>
              {!inline && (
                <div className="border-l-2 border-primary/60 pl-2 whitespace-pre-wrap wrap-anywhere text-[13px]">
                  <strong>You</strong> · {d.text}
                </div>
              )}
              <div className="text-muted-foreground">
                {briefs.length
                  ? 'Included in ' + briefs.length + (briefs.length === 1 ? ' brief' : ' briefs')
                  : 'No recorded brief yet'}
              </div>
              {[...cycles].map(([cycle, steps]) => (
                <div key={cycle} className="flex min-w-0 flex-wrap items-center gap-1">
                  <span className="mr-1 text-muted-foreground">Cycle {cycle}</span>
                  {steps.map(transcript)}
                </div>
              ))}
            </section>
          )
        })}
      </CollapsibleContent>
    </Collapsible>
  )
}
