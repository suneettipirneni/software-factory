import type { Artifact } from '../../shared/artifacts.ts'
import { reviewState } from '../../shared/automaticReview.ts'
import type { Goal } from '../../shared/loops.ts'
import { visualProof } from '../../shared/visualProof.ts'
import type { ReviewSignoff, Task } from '../tasks/types.ts'
import { transcriptFor } from '../team/checkAttempts.ts'
import { deliveryState, reviewDecision } from './delivery.ts'
import { reviewEvidence } from './reviewEvidence.ts'

// The gallery freezes its items on open. Resolve authority from the live
// checkpoint and task set each time, never from that gallery snapshot.
export function demoReview(goal: Goal, tasks: Task[], file: Artifact) {
  const state = reviewState(goal, tasks)
  if (state.phase !== 'visual') return
  const proof = visualProof(goal)
  if (proof.phase !== 'pending' || proof.recordings.length !== 1) return
  const [clip] = proof.recordings
  if (!sameClip(clip, file)) return
  const final = goal.steps.at(-1)!
  const task = transcriptFor(goal, final, tasks)
  if (!task || task !== state.task) return
  const builders = goal.steps.filter((s) => s.job === clip.job)
  if (builders.length !== 1 || builders[0].role !== 'Builder') return
  const source = transcriptFor(goal, builders[0], tasks)
  if (!source || source.outcome !== 'completed') return
  const matches = source.entries.slice(source.base ?? 0).filter((e) => e.artifact?.id === clip.id)
  const current = matches[0]?.artifact
  if (matches.length !== 1 || !current || !sameClip(clip, current)) return
  const delivery = deliveryState(task, tasks, [goal])
  const failed = reviewEvidence(task, tasks).filter((item) => item.failed).length
  // reviewState requires an untouched review with no prerequisites.
  if (
    reviewDecision({ ...delivery.task, ...state.receipt }, failed, [], delivery.blocked).phase !==
    'ready'
  )
    return
  const signoff: ReviewSignoff = {
    ...state.receipt,
    visualDecision: { kind: 'recording', file: file.id, job: file.job },
  }
  return { task, signoff }
}

export function sameClip(a: Artifact, b: Artifact) {
  return (
    a.id === b.id &&
    a.job === b.job &&
    a.name === b.name &&
    a.bytes === b.bytes &&
    a.caption === b.caption &&
    a.created === b.created
  )
}
