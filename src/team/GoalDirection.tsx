import { toast } from 'sonner'
import type { ThreadReview } from './threadRevision'
import { directionDraft, type DirectionDraft } from './directionDraft'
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
  pendingHandoff?: boolean
  review?: ThreadReview
  control: ReturnType<typeof useGoals>
  id: string
  from?: { repo: string; channel: string; root: string }
  draft: string
  locations?: string[]
  sent: (text: string, job?: string) => void
}
export function GoalDirection({
  control,
  id,
  draft,
  sent,
  from,
  locations,
  review,
  pendingHandoff,
}: Props) {
  const [status, dispatch] = useReducer(steer, { state: 'idle' })
  const goal = control.goals.find((g) => g.id === id)
  const step = goal?.steps.at(-1)
  const question = goal && waitingQuestion(goal)
  const stalled = goal && goalTransition(goal, 'retry-stall')
  const extension = goal && goalTransition(goal, 'extend-cycle')
  const target = JSON.stringify([
    id,
    step?.job,
    question?.id,
    !!stalled,
    !!extension,
    goal?.status === 'review' ? [goal.cycle, goal.budget, goal.write] : null,
  ])
  // Source threads already require an explicit delivery selection on restore.
  const [prior, set] = useState<DirectionDraft>({
    phase: from || !draft.trim() ? 'bound' : 'restored',
    target,
  })
  const binding = directionDraft(prior, { type: 'observe', target, empty: !draft.trim() })
  if (binding !== prior) set(binding)
  const confirm = () => set((current) => directionDraft(current, { type: 'confirm', target }))
  if (!goal || !step) return null
  if (question)
    return (
      <BlockerAnswer
        goal={goal}
        control={control}
        available
        confirmDraft={binding.phase === 'bound' ? undefined : confirm}
        draft={draft}
        from={from}
        sent={sent}
      />
    )
  if ((stalled || extension) && binding.phase === 'bound')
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
  if (pendingHandoff)
    return (
      <div role="status" className="team-direction">
        Revision pending · Replies stay in Team. Only the saved feedback goes to the next cycle.
      </div>
    )
  if (review && !from && goal.status === 'review' && step.job === review.task.job) {
    const text = draft.trim()
    const bound = binding.phase === 'bound'
    const sending = status.state === 'sending'
    const disabled = control.busy || sending || !text || text.length > 3000
    async function revise() {
      if (!goal || !step || !review || disabled || !bound) return
      const job = step.job
      dispatch({ type: 'send', job, text })
      try {
        const ok = await review.send({ goal, task: review.task, text })
        dispatch({ type: ok ? 'accept' : 'reject', job })
        if (ok) sent(text, job)
        else toast.error('Revision unconfirmed. Check Waiting on you before retrying.')
      } catch (error) {
        dispatch({ type: 'reject', job })
        toast.error(error instanceof Error ? error.message : 'Could not send the revision.')
      }
    }
    return (
      <div className="team-direction flex-wrap">
        <span role="status">
          {!bound
            ? 'Check draft for ' + sessionCode(step.id)
            : text.length > 3000
              ? 'Shorten feedback to 3,000 characters.'
              : 'Next Builder'}{' '}
          · Cycle {goal.cycle + 1} · {goal.write ? 'Workspace write' : 'Read only'}
        </span>
        {bound ? (
          <Button
            size="xs"
            variant="secondary"
            title="Request changes and verify them in a new cycle. Enter posts to Team."
            disabled={disabled}
            onClick={revise}
          >
            <Signpost />
            {sending ? 'Sending…' : 'Send to Builder'}
          </Button>
        ) : (
          <Button size="xs" variant="outline" onClick={confirm}>
            Use for this review
          </Button>
        )}
      </div>
    )
  }
  if (!goalTransition(goal, 'guide') && !question && !stalled && !extension)
    return (
      <div className="team-direction">
        {from
          ? teamGoalNote(goal)
          : 'Reply to an agent’s message to ask a question. Plain posts stay in Team.'}
      </div>
    )
  const recipient = extension
    ? 'final review'
    : stalled
      ? 'paused review'
      : nextRecipient(goal, goal.steps.length - 1)
  if (binding.phase !== 'bound')
    return (
      <div className="team-direction">
        <span role="status">
          {binding.phase === 'restored' ? 'Draft restored.' : 'Turn changed.'} Check the recipient
          before sending · {sessionCode(step.id)}
        </span>
        <Button size="xs" variant="outline" onClick={confirm}>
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
