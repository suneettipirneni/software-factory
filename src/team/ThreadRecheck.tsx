import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { ChangingText } from '@/components/ui/changing-text'
import { Button } from '@/components/ui/button'
import type { Goal } from '../../shared/loops'
import type { Task } from '../tasks/types'
import type { useGoals } from '../goals/useGoals'
import { RecheckDelivery } from '../transcript/RecheckDelivery'
import { threadRecheck } from './recheckState'

export function ThreadRecheck({
  goal,
  job,
  tasks,
  pending,
  control,
  show,
  openGoal,
}: {
  goal: Goal
  job: string
  tasks: Task[]
  pending: boolean
  control: ReturnType<typeof useGoals>
  show: (task: Task, tab: string) => void
  openGoal: (id: string) => void
}) {
  const state = threadRecheck(goal, job, tasks, pending)
  if (!state) return null
  if (state.phase === 'offer')
    return (
      <section
        aria-label="Recheck delivery"
        className="my-1 rounded-md border border-amber-400/20 bg-amber-400/5 p-2.5 text-xs"
      >
        <span className="text-amber-300">{state.note}</span>
        {control.goals.some((g) => g.status === 'running') ? (
          <p>Finish the running goal to recheck.</p>
        ) : (
          <RecheckDelivery
            key={JSON.stringify([goal.id, job, goal.write, goal.budget])}
            goal={goal}
            job={job}
            run={control.load}
            busy={control.busy}
          />
        )}
      </section>
    )
  return (
    <div
      role="status"
      aria-label="Recheck progress"
      className="my-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
    >
      <RefreshCw
        className={
          'size-3.5 text-primary ' +
          (state.phase === 'active' ? 'motion-safe:animate-spin [animation-duration:3s]' : '')
        }
      />
      <span>
        {goal.cycle === goal.verificationRetry?.cycle ? 'Recheck' : 'Cycle ' + goal.cycle}
      </span>{' '}
      · <ChangingText>{state.note}</ChangingText>
      <Button
        variant="ghost"
        size="xs"
        onClick={() => (state.phase === 'review' ? show(state.task, 'Review') : openGoal(goal.id))}
      >
        {state.phase === 'review' ? 'View latest review' : 'Open goal'}
        <ArrowUpRight />
      </Button>
    </div>
  )
}
