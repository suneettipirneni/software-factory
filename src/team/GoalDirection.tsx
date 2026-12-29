import { teamGoalNote } from './retryTrace.ts'
import { ContinueCycle } from '../goals/ContinueCycle'
import { BlockerAnswer } from '../goals/BlockerAnswer'
import { sessionCode } from '../../shared/sessionCode'
import { goalTransition, waitingQuestion } from '../../shared/loops'
import { nextRecipient } from './goalGuides'
import { useReducer, useState } from 'react'
import { remainingTeamChecks, teamCheckLength } from '../../shared/rechecks'
import { ListChecks, Signpost } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { useGoals } from '../goals/useGoals'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@/components/ui/select'
import { recipientTransition, type Recipient } from './sessionReplies'
import { steer } from './feed'

type Props = {
  control: ReturnType<typeof useGoals>
  id: string
  from?: { repo: string; channel: string; root: string }
  draft: string
  locations?: string[]
  sent: (text: string) => void
}
export function GoalDirection({ control, id, draft, sent, from, locations }: Props) {
  const [status, dispatch] = useReducer(steer, { state: 'idle' })
  const goal = control.goals.find((g) => g.id === id)
  const step = goal?.steps.at(-1)
  const [bound, setBound] = useState(step?.job)
  if (!draft.trim() && bound !== step?.job) setBound(step?.job)
  if (!goal || !step) return null
  const question = waitingQuestion(goal)
  if (question && bound === step.job)
    return (
      <BlockerAnswer
        goal={goal}
        control={control}
        available
        draft={draft}
        from={from}
        sent={sent}
      />
    )
  const stalled = goalTransition(goal, 'retry-stall')
  const extension = goalTransition(goal, 'extend-cycle')
  if ((stalled || extension) && bound === step.job)
    return (
      <ContinueCycle
        key={step.job}
        goal={goal}
        job={step.job}
        draft={draft}
        from={from}
        control={control}
        sent={sent}
      />
    )
  if (!goalTransition(goal, 'guide') && !question && !stalled && !extension)
    return <div className="team-direction">{teamGoalNote(goal)} · Replies stay in Team.</div>
  const recipient = extension
    ? 'final review'
    : stalled
      ? 'paused review'
      : (question?.author ?? nextRecipient(goal, goal.steps.length - 1))
  if (bound !== step.job)
    return (
      <div className="team-direction">
        <span role="status">Work advanced while you were typing. Draft retained.</span>
        <Button size="xs" variant="outline" onClick={() => setBound(step.job)}>
          Use {recipient}
        </Button>
      </div>
    )
  const text = draft.trim()
  const pending = status.state === 'sending'
  const remaining = remainingTeamChecks(goal)
  const checkAllowed = !!remaining && text.length <= teamCheckLength
  async function guide(job: string, action: 'guide' | 'require-check') {
    if (!text || pending) return
    dispatch({ type: 'send', job, text })
    const ok = await control.load({ action, id, job, guidance: text, from, locations })
    dispatch({ type: ok ? 'accept' : 'reject', job })
    if (ok) sent(text)
  }
  return (
    <div className="team-direction flex-wrap">
      <span className="min-w-0 truncate" role="status">
        {status.state === 'rejected'
          ? 'Guidance unconfirmed. Check the thread before retrying.'
          : text.length > 4000
            ? 'Limit guidance to 4,000 characters.'
            : (step.agent || step.role) + ' working → ' + recipient + ' · Post stays in Team.'}
      </span>
      <div className="ml-auto flex max-w-full flex-wrap items-center gap-1">
        {text && (
          <Button
            size="xs"
            variant="outline"
            disabled={!checkAllowed || control.busy || pending}
            onClick={() => guide(step.job, 'require-check')}
            title="Add a mandatory acceptance check to this delivery"
          >
            <ListChecks /> Require check
          </Button>
        )}
        <Button
          size="xs"
          variant="secondary"
          disabled={!text || text.length > 4000 || control.busy || pending}
          title="Send guidance to the next goal turn if one runs"
          onClick={() => guide(step.job, 'guide')}
        >
          <Signpost />
          {pending ? 'Sending…' : 'Guide next turn'}
        </Button>
      </div>
      {text && (
        <span className="w-full text-xs text-muted-foreground">
          {!remaining
            ? 'All four Team checks are in use.'
            : !checkAllowed
              ? 'Shorten to ' + teamCheckLength + ' characters to require a check.'
              : step.role === 'Reviewer'
                ? 'Requiring a check starts another cycle after review.'
                : 'Required checks need Reviewer evidence. ' + remaining + ' left.'}
        </span>
      )}
    </div>
  )
}

// Binding is to one running job. A new turn, even in the same delivery,
// requires an explicit choice before the draft can steer that turn.
export function DeliveryDirection({
  ids,
  from,
  control,
  draft,
  locations,
  sent,
}: Omit<Props, 'id' | 'from'> & { ids: string[]; from: NonNullable<Props['from']> }) {
  const candidates = control.goals.flatMap((g) => {
    const step = g.steps.at(-1)
    if (
      !step ||
      g.repo !== from.repo ||
      !ids.includes(g.id) ||
      (!goalTransition(g, 'guide') &&
        !waitingQuestion(g) &&
        !goalTransition(g, 'retry-stall') &&
        !goalTransition(g, 'extend-cycle'))
    )
      return []
    return [{ goal: g, step }]
  })
  const jobs = candidates.map((c) => c.step.job)
  const [prior, select] = useState<Recipient>({ phase: draft ? 'choose' : 'initial' })
  const state = recipientTransition(prior, { type: 'observe', jobs })
  if (state !== prior) select(state)
  const active =
    state.phase === 'selected' ? candidates.find((c) => c.step.job === state.job) : undefined
  if (!jobs.length)
    return state.phase === 'lost' && draft ? (
      <div className="team-direction" role="status">
        Turn ended. Your draft stays in Team.
      </div>
    ) : null
  return (
    <>
      <div className="team-direction">
        <span className="shrink-0">{state.phase === 'lost' ? 'Turn changed' : 'Delivery'}</span>
        <Select
          disabled={control.busy}
          value={active?.step.job ?? ''}
          onValueChange={(job) => select(recipientTransition(state, { type: 'select', job, jobs }))}
        >
          <SelectTrigger
            size="sm"
            aria-label="Delivery to guide"
            className="min-w-0 flex-1 overflow-hidden [&_[data-slot=select-value]]:truncate"
          >
            <SelectValue placeholder="Choose a turn to guide" />
          </SelectTrigger>
          <SelectContent className="max-w-[90vw]">
            {candidates.map(({ step, goal }) => (
              <SelectItem key={step.job} value={step.job}>
                {goal.title} · {step.agent || step.role} · {sessionCode(step.id)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {active && (
        <GoalDirection
          key={active.step.job}
          from={from}
          control={control}
          id={active.goal.id}
          draft={draft}
          locations={locations}
          sent={sent}
        />
      )}
    </>
  )
}
