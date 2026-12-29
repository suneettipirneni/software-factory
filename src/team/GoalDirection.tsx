import { goalTransition } from '../../shared/loops'
import { useReducer } from 'react'
import { Signpost } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { useGoals } from '../goals/useGoals'
import { steer } from './feed'

type Props = {
  control: ReturnType<typeof useGoals>
  id: string
  draft: string
  sent: (text: string) => void
}
export function GoalDirection({ control, id, draft, sent }: Props) {
  const [status, dispatch] = useReducer(steer, { state: 'idle' })
  const goal = control.goals.find((g) => g.id === id)
  const step = goal?.steps.at(-1)
  if (!goal || !step) return null
  if (!goalTransition(goal, 'guide'))
    return <div className="team-direction">{goal.note} · Replies stay in Team.</div>
  const text = draft.trim()
  const pending = status.state === 'sending'
  async function guide(job: string) {
    if (!text || pending) return
    dispatch({ type: 'send', job, text })
    const ok = await control.load({ action: 'guide', id, job, guidance: text })
    dispatch({ type: ok ? 'accept' : 'reject', job })
    if (ok) sent(text)
  }
  return (
    <div className="team-direction">
      <span className="min-w-0 truncate" role="status">
        {status.state === 'rejected'
          ? 'Guidance not sent. Check the turn before retrying.'
          : text.length > 4000
            ? 'Limit guidance to 4,000 characters.'
            : (step.agent || step.role) + ' · Cycle ' + step.cycle}
      </span>
      <Button
        size="xs"
        variant="secondary"
        disabled={!text || text.length > 4000 || control.busy || pending}
        title="Send guidance to the next goal turn if one runs"
        onClick={() => guide(step.job)}
      >
        <Signpost />
        {pending ? 'Sending…' : 'Guide next turn'}
      </Button>
    </div>
  )
}
