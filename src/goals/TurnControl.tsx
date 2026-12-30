import { CircleX, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { goalPhase, goalTransition, type Goal } from '../../shared/loops'
import type { useGoals } from './useGoals'

type Props = {
  goal: Goal
  control: ReturnType<typeof useGoals>
  editor?: { guidance: string; clear: () => void }
}

// Team never consumes an unsent draft. A write retry goes through Goals so
// the operator can inspect partial edits and add instructions first.
export function TurnControl({ goal, control, editor }: Props) {
  const step = goal.steps.at(-1)
  if (!step) return null
  const phase = goalPhase(goal)
  const name = step.agent || step.role
  const size = editor ? 'sm' : 'xs'
  if ((phase === 'working' || phase === 'pausing') && goalTransition(goal, 'cancel-turn'))
    return (
      <Button
        key={step.job}
        size={size}
        variant={editor ? 'outline' : 'ghost'}
        disabled={control.busy}
        title="Interrupt this assignment and keep the goal. Existing edits stay on disk."
        onClick={() => control.load({ action: 'cancel-turn', id: goal.id, job: step.job })}
      >
        <CircleX /> Cancel turn · {name}
      </Button>
    )
  if (
    step.cancellation !== 'cancelled' ||
    !goalTransition(goal, 'resume') ||
    (!editor && step.role === 'Builder' && goal.write)
  )
    return null
  return (
    <Button
      key={'retry-' + step.job}
      size={size}
      disabled={control.busy}
      onClick={async () => {
        if (
          await control.load({
            action: 'resume',
            id: goal.id,
            job: step.job,
            guidance: editor?.guidance ?? '',
          })
        )
          editor?.clear()
      }}
    >
      <RotateCcw />
      {goal.reviewBuilders && goal.next === 'Builder'
        ? 'Request new Builder approval'
        : 'Retry ' + name}
    </Button>
  )
}
