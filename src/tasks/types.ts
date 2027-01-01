export const stations = ['Planning', 'Building', 'Review', 'Testing'] as const
export type Station = (typeof stations)[number]
export type Stage = Station | 'Queued' | 'Done'
export type Agent = 'Claude' | 'Codex'
export type Entry = {
  sessionReview?:
    'reviewing' | 'correcting' | 'passed' | 'blocked' | 'stalled' | 'failed' | 'stopped'
  reviewRetry?: boolean
  skill?: import('../../shared/production/training').InstalledSkill
  verificationGap?: import('../../shared/verificationGap').VerificationGap
  previousTeam?: { job: string; channel: string; discussion: string; notes: string[] }
  previousHuman?: { job: string; note: string; additional?: string[] }
  previousResult?: import('../../shared/sessionResult').SessionResult
  artifact?: import('../../shared/artifacts').Artifact
  teamUpdate?: import('../../shared/teamUpdate').TeamUpdate
  steeringId?: string
  blockerId?: string
  kind: 'user' | 'assistant' | 'tool' | 'diff' | 'status'
  text: string
  reconnecting?: boolean
  durationMs?: number
  origin?: string
  streaming?: boolean
  toolState?: import('ai').DynamicToolUIPart['state']
  detail?: string
  time?: string
  agent?: Agent
}
export type PatchNote = {
  patchId?: string
  replyDraft?: string
  id: string
  path: string
  index: number
  line?: import('@pierre/diffs').SelectedLineRange
  body: string
  created?: number
  replies?: { id: string; body: string; created: number }[]
  resolved: boolean
}
export type ReviewSignoff = Required<Pick<Task, 'acceptance' | 'evidence'>> &
  Pick<Task, 'visualDecision'>
export type Task = {
  automation?: import('../../shared/contracts').AutomationRun
  parent?: number
  folder?: string
  savedEvents?: number[]
  comments?: PatchNote[]
  reviewedPatches?: string[]
  id: number
  title: string
  repo: string
  branch: string
  stage: Stage
  agent: Agent
  seconds: number
  checks?: number
  paused?: boolean
  entries: Entry[]
  source: 'Demo' | 'Transcript' | 'Local' | 'Codex'
  delegation?: import('../../shared/delegation').Delegation
  investigation?: import('../../shared/ciInvestigation').CiInvestigation
  references?: string[]
  referenceReceipts?: import('../../shared/contracts').ReferenceReceipt[]
  instructions?: string
  profile?: string
  profileId?: string
  profileRole?: import('../../shared/loops').Role
  pauseReason?: import('../../shared/contracts').PauseReason
  outcome?: 'paused' | 'running' | 'completed' | 'failed' | 'stopped' | 'interrupted'
  snooze?: number
  startedAt?: number
  lastEvent?: number
  plan?: { step: string; status: string }[]
  createdAt?: number
  report?: string
  replaces?: number
  dispatchId?: string
  requires?: number[]
  handoff?: {
    discussion?: string
    attempt?: string
    from: string
    previous?: number
    channel: string
    topic: string
    turn: number
    limit: number | null
  }
  handoffFiled?: boolean
  goal?: string
  goalRole?: import('../../shared/loops').Role
  goalCycle?: number
  startedJob?: string
  steerableJob?: string
  job?: string
  base?: number
  recoveredJob?: string
  resumedFrom?: string
  resumable?: boolean
  access?: 'workspace-write' | 'read-only'
  side?: boolean
  browser?: string
  model?: string
  effort?: import('../../shared/models').Runtime['effort']
  playbook?: string
  pinned?: boolean
  feedback?: string
  failureNote?: string
  acceptance?: { text: string; done: boolean; post?: string }[]
  evidence?: string
  visualDecision?: import('../../shared/visualProof').VisualDecision
  reviewAutomation?: 'approved' | 'reopened'
  decision?: string
  repairProof?: import('../../shared/repairChanges').RepairProof
  following?: boolean
}
export const colors: Record<Stage, string> = {
  Planning: '#7fbfff',
  Building: '#bf92ff',
  Testing: '#51d575',
  Review: '#f6ce6e',
  Queued: '#999aa3',
  Done: '#77deaf',
}
