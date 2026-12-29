import type { Task } from '../tasks/types.ts'

type Owner = 'team' | 'inspector'
export type ActiveComposer = { job?: string; draft?: string }

export function ownsDraft(
  active: ActiveComposer | undefined,
  job: string,
  owner: Owner,
  sent: string,
) {
  return active?.job === job && (owner === 'inspector' || active.draft === sent)
}
type Attempt = {
  phase: 'sending' | 'uncertain'
  owner: Owner
  text: string
  blockerId?: string
  requestId: string
  accepted: (sent: string) => void
}
type Event =
  { type: 'accept' | 'reject' | 'uncertain'; attempt: Attempt } | { type: 'observe'; task: Task }

export function canGuide(task: Task) {
  return (
    task.source === 'Codex' &&
    !!task.following &&
    !!task.job &&
    task.steerableJob === task.job &&
    !task.goal &&
    !task.side &&
    !task.handoff &&
    !task.automation
  )
}

// Each job has one steering slot shared by both composers. Only the originating
// draft can be acknowledged, whichever composer observes the journal first.
export function steeringDelivery() {
  const pending = new Map<string, Attempt>()
  const listeners = new Set<() => void>()
  function publish(job: string, next?: Attempt) {
    if (next) pending.set(job, next)
    else pending.delete(job)
    listeners.forEach((listener) => listener())
  }
  function begin(
    job: string,
    owner: Owner,
    text: string,
    accepted: Attempt['accepted'],
    blockerId?: string,
  ) {
    if (!text.trim() || text.trim().length > 16000) return
    const prior = pending.get(job)
    if (
      prior &&
      (prior.phase === 'sending' ||
        prior.owner !== owner ||
        prior.blockerId !== blockerId ||
        prior.text.trim() !== text.trim())
    )
      return
    const attempt: Attempt = {
      phase: 'sending',
      owner,
      text,
      blockerId,
      requestId: prior?.requestId ?? crypto.randomUUID(),
      accepted,
    }
    publish(job, attempt)
    return attempt
  }
  function transition(job: string, event: Event) {
    const attempt = pending.get(job)
    if (!attempt) return 'stale'
    if (event.type === 'observe') {
      const task = event.task
      if (task.job !== job) return 'stale'
      if (
        !task.entries.some(
          (e) =>
            e.kind === 'user' &&
            e.steeringId === attempt.requestId &&
            e.blockerId === attempt.blockerId,
        )
      ) {
        if (task.following) return 'waiting'
        publish(job)
        return 'closed'
      }
    } else if (event.attempt !== attempt || attempt.phase !== 'sending') return 'stale'
    if (event.type === 'uncertain') {
      publish(job, { ...attempt, phase: 'uncertain' })
      return 'uncertain'
    }
    publish(job)
    if (event.type === 'reject') return 'rejected'
    attempt.accepted(attempt.text)
    return 'accepted'
  }
  return {
    begin,
    transition,
    pendingJobs: () => pending.keys(),
    read: (job?: string) => (job ? pending.get(job) : undefined),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
