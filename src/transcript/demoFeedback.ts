import { canRepeat } from '../../shared/cycleLimit.ts'
import { transcriptFor } from '../team/checkAttempts.ts'
import type { Artifact } from '../../shared/artifacts.ts'
import type { Goal } from '../../shared/loops.ts'
import { revisionChecks } from '../../shared/rechecks.ts'
import { reviewHeading, reviewRevision } from '../../shared/reviewRevision.ts'
import { sessionCode } from '../../shared/sessionCode.ts'
import { demoReview } from './demoReview.ts'
import type { Task } from '../tasks/types.ts'

export type FeedbackState =
  | { phase: 'idle' }
  | { phase: 'editing'; at: number; text: string }
  | { phase: 'sending'; at: number; text: string }
type FeedbackEvent =
  | { type: 'open'; at: number }
  | { type: 'edit'; text: string }
  | { type: 'cancel' }
  | { type: 'send' }
  | { type: 'failed' | 'confirmed' }

export function feedbackTransition(state: FeedbackState, event: FeedbackEvent): FeedbackState {
  if (state.phase === 'idle') {
    if (event.type === 'open' && Number.isFinite(event.at) && event.at >= 0)
      return { phase: 'editing', at: event.at, text: '' }
  } else if (state.phase === 'editing') {
    if (event.type === 'edit') return { ...state, text: event.text }
    if (event.type === 'cancel') return { phase: 'idle' }
    if (event.type === 'send' && state.text.trim() && state.text.length <= 3000)
      return { ...state, phase: 'sending' }
  } else {
    if (event.type === 'failed') return { ...state, phase: 'editing' }
    if (event.type === 'confirmed') return { phase: 'idle' }
  }
  return state
}

export function timecode(at: number) {
  const ms = Math.floor(at * 1000)
  return (
    String(Math.floor(ms / 60000)).padStart(2, '0') +
    ':' +
    String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  )
}

export type DemoNote = { goal: Goal; file: Artifact; task: Task; at: number; text: string }
export type SendDemoNote = (note: DemoNote) => Promise<boolean>

export function demoRevision({ goal, file, task, at, text }: DemoNote, tasks: Task[]) {
  if (
    !Number.isFinite(at) ||
    at < 0 ||
    !text.trim() ||
    text.length > 3000 ||
    goal.reviewBuilders ||
    !canRepeat(goal)
  )
    return
  const current = demoReview(goal, tasks, file)
  if (!current || current.task !== task) return
  const source = goal.steps.find((step) => step.job === file.job)!
  const feedback =
    'Builder demo · ' +
    sessionCode(source.id) +
    ' · ' +
    timecode(at) +
    ' · ' +
    file.id +
    '\n' +
    text.trim()
  const patch = { feedback, decision: 'Changes requested' as const }
  const revision = reviewRevision(goal, { ...task, ...patch })
  if (revision.phase === 'ready') return { patch, request: revision.request }
}

// Reconnect a historical note only to the Builder from that exact reviewed
// cycle. A pasted timestamp in chat has no authority to load an artifact.
export function demoMoment(
  goal: Goal,
  reviewer: Goal['steps'][number],
  content: string,
  tasks: Task[],
) {
  if (!goal.visualReview || reviewer.role !== 'Reviewer' || reviewer.outcome !== 'completed') return
  const match = marker.exec(content)
  if (!match || !content.slice(match[0].length).trim()) return
  const [, session, minutes, seconds, ms, id] = match
  const at = Number(minutes) * 60 + Number(seconds) + Number(ms) / 1000
  const builders = goal.steps.filter(
    (s) =>
      s.role === 'Builder' &&
      s.cycle === reviewer.cycle &&
      s.outcome === 'completed' &&
      sessionCode(s.id) === session,
  )
  const [builder] = builders
  if (builders.length !== 1 || goal.steps.indexOf(builder) >= goal.steps.indexOf(reviewer)) return
  const clips = builder.artifacts?.filter(
    (f) => f.id === id && f.job === builder.job && /\.(mp4|webm)$/i.test(f.name),
  )
  if (clips?.length !== 1) return
  const source = transcriptFor(goal, builder, tasks)
  if (!source || source.outcome !== 'completed') return
  const file = clips[0]
  return {
    file,
    source,
    at,
    text: content.slice(match[0].length),
    label: minutes + ':' + seconds + '.' + ms,
  }
}

const marker = /^Builder demo · (SF-\d+) · (\d{2,6}):([0-5]\d)\.(\d{3}) · ([a-f0-9-]{36})\n/

// A check label alone cannot identify a prior request. Require the saved
// guide and its unique Reviewer before displaying any operator feedback.
export function correctionFor(goal: Goal, index: number, text: string, tasks: Task[] = []) {
  if (index < goal.checks.length) return
  const check = revisionChecks(goal)[index - goal.checks.length]
  if (!check || check.required || check.text !== text) return
  const guides = goal.guides?.filter((g) => g.index === check.index)
  if (guides?.length !== 1 || !guides[0].revision) return
  const steps = goal.steps.filter((s) => s.job === guides[0].job)
  const [reviewer] = steps
  if (
    steps.length !== 1 ||
    reviewer.role !== 'Reviewer' ||
    reviewer.outcome !== 'completed' ||
    reviewer.cycle >= goal.cycle
  )
    return
  const heading = reviewHeading(reviewer.id, reviewer.cycle)
  const saved = goal.feedback[check.index]
  if (!saved?.startsWith(heading)) return
  const content = saved.slice(heading.length)
  if (!content.trim()) return
  const moment = demoMoment(goal, reviewer, content, tasks)
  return { text: goal.visualReview ? content.replace(marker, '$1 · $2:$3.$4\n') : content, moment }
}
