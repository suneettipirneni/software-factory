import { useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Goal } from '../../shared/loops'
import type { ReviewSignoff, Task } from '../tasks/types'
import { ArtifactList } from './ArtifactList'
import { cycleArtifacts } from './artifactSources'
import { DemoApproval } from './DemoApproval'
import { demoReview } from './demoReview'
import { transitionApproval, type Approval } from './reviewDesk'

export type DemoActions = {
  approve: (task: Task, signoff: ReviewSignoff) => Promise<void>
  send?: import('./demoFeedback').SendDemoNote
}

export function CycleArtifacts({
  goal,
  tasks,
  cycle = goal.cycle,
  compact,
  actions,
}: {
  goal: Goal
  tasks: Task[]
  cycle?: number
  compact?: boolean
  actions?: DemoActions
}) {
  return (
    <ArtifactList
      compact={compact}
      items={cycleArtifacts(goal, cycle, tasks)}
      videoAction={(file, close, pause) => {
        if (!actions || cycle !== goal.cycle || !goal.visualReview) return null
        const review = demoReview(goal, tasks, file)
        if (!review) return null
        return (
          <ConfirmDemo
            key={review.task.job}
            title={goal.title}
            signoff={review.signoff}
            feedback={{ goal, file, pause, task: review.task, send: actions.send }}
            submit={() => actions.approve(review.task, review.signoff)}
            close={close}
          />
        )
      }}
    />
  )
}

function ConfirmDemo({
  feedback,
  title,
  signoff,
  submit,
  close,
}: {
  feedback: import('./DemoFeedbackForm').FeedbackProps
  title: string
  signoff: ReviewSignoff
  submit: () => Promise<void>
  close: () => void
}) {
  const [state, set] = useState<Approval>({ phase: 'idle' })
  const attempt = useRef(state)
  function transition(next: Approval) {
    attempt.current = next
    set(next)
  }
  async function confirm() {
    const saving = transitionApproval(attempt.current, { type: 'submit', allowed: true })
    if (saving === attempt.current) return
    transition(saving)
    try {
      await submit()
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Could not confirm approval. Check the delivery record.'
      transition(transitionApproval(saving, { type: 'reject', message }))
      toast.error(message)
      return
    }
    transition(transitionApproval(saving, { type: 'confirm' }))
    toast.success('Approved locally · ' + title)
    close()
  }
  return (
    <DemoApproval
      close={close}
      feedback={feedback}
      title={title}
      signoff={signoff}
      save={state}
      submit={confirm}
    />
  )
}
