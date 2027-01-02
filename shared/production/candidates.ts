export type Candidate = 0 | 1
// Older checkpoints and manager guidance have no blind assignment.
export type RepairFeedback = string | { copy: 'A' | 'B'; reason: string }
// An unverified checkpoint is never a candidate or a source of passing evidence.
export type RepairHistory = {
  entries: { copy: 'A' | 'B'; reason: string }[]
  experiment?: { invariant: string; factors: { name: string; values: string[] }[] }
  strength?: 2 | 3
}
export type TrialDraft = {
  // Routing only. All test evidence must be collected again after a restart.
  submitted?: true
  history?: RepairHistory
  patch: string
  requiredCases: string[]
  feedback: RepairFeedback[]
}
export type CandidateEvidence = {
  reviewerSlot?: 2|3
  role: 'builder' | 'reviewer'
  model: string
  round: number
  candidate: Candidate
  command: string
  exitCode: number
  output: string
  elapsedMs?: number
  regression?: string
  failedCases?: string[]
  replayed?: string[]
}

export type CandidateReport = { round: number; candidate: Candidate; text: string }
export type CandidateResult = {
  verdict: 'winner' | 'tie' | 'blocked'
  winner: Candidate | null
  unanimous?: boolean
  patch: string
  alternatives?: [string, string]
  reports?: CandidateReport[]
  assessment: string
  rounds: number
  /** Builder failures caught before dispatch to either reviewer. */
  deferredReviews?: number[]
  evidence: CandidateEvidence[]
}

// An identical pair has no meaningful A/B choice. Keep both independent
// journals and the raw tie verdict, including for older saved comparisons.
export function sharedPatch(result?: CandidateResult) {
  if (result?.verdict !== 'tie' || !result.alternatives) return
  const [a, b] = result.alternatives
  return a && a === b ? a : undefined
}

type Phase =
  | 'ready'
  | 'building'
  | 'reviewing'
  | 'correcting'
  | 'rechecking'
  | 'finished'
  | 'failed'
  | 'cancelled'
type Event = 'start' | 'repairBuild' | 'built' | 'correct' | 'decide' | 'fail' | 'cancel'
const transitions: Record<Phase, Partial<Record<Event, Phase>>> = {
  ready: { start: 'building' },
  building: { repairBuild: 'correcting', built: 'reviewing' },
  reviewing: { correct: 'correcting', decide: 'finished' },
  correcting: { repairBuild: 'correcting', built: 'rechecking' },
  rechecking: { correct: 'correcting', decide: 'finished' },
  finished: {},
  failed: {},
  cancelled: {},
}

export function candidateTransition(phase: Phase, event: Event): Phase {
  if (phase !== 'finished' && phase !== 'failed' && phase !== 'cancelled') {
    if (event === 'fail') return 'failed'
    if (event === 'cancel') return 'cancelled'
  }
  const next = transitions[phase][event]
  if (!next) throw Error(`Cannot ${event} while candidate comparison is ${phase}.`)
  return next
}
