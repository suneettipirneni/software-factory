export type GitHubItemSelector = { kind: 'pull' | 'issues'; number: number }

export type WorkItem = {
  number: number
  state?: 'OPEN' | 'CLOSED' | 'MERGED'
  title: string
  body: string
  url: string
  author: { login: string } | null
  updatedAt: string
  labels: { name: string }[]
  assignees?: { login: string }[]
  isDraft?: boolean
  headRefName?: string
  headRefOid?: string
  baseRefName?: string
  reviewDecision?: string
  additions?: number
  deletions?: number
}
export type GitHubData = {
  unavailable: (string | false)[]
  repo: string
  issues: WorkItem[]
  pulls: WorkItem[]
  runs: WorkflowRun[]
}

export type CheckResult = { name: string; state: string; result: 'passed' | 'failed' | 'other' }

export type ReviewComment = {
  id: string
  author: string
  body: string
  url: string
}
export type ReviewThread = {
  id: string
  path: string
  line: number | null
  resolved: boolean
  outdated: boolean
  comments: ReviewComment[]
  totalComments: number
}
export type ReviewSnapshot = {
  repo: string
  pull: number
  head: string
  threads: ReviewThread[]
  total: number
  truncated: boolean
}

export type RunIdentity = { repo: string; run: number; attempt: number; head: string }
export type WorkflowRun = RunIdentity & {
  name: string
  headBranch: string
  status: string
  conclusion: string
}
export type WorkflowStep = { number: number; name: string; status: string; conclusion: string }
export type WorkflowJob = {
  id: number
  name: string
  status: string
  conclusion: string
  steps: WorkflowStep[]
  stepCount: number
}
export type WorkflowSnapshot = RunIdentity & { jobs: WorkflowJob[]; total: number }
const failureResults = new Set([
  'failure',
  'timed_out',
  'action_required',
  'startup_failure',
  'error',
])
export function failed(conclusion: string) {
  return failureResults.has(conclusion.toLowerCase())
}
export function runSource({ repo, run }: RunIdentity) {
  return 'https://github.com/' + repo + '/actions/runs/' + run
}
export function sameRun(a: RunIdentity, b: RunIdentity) {
  return (
    a.repo.toLowerCase() === b.repo.toLowerCase() &&
    a.run === b.run &&
    a.head === b.head &&
    a.attempt === b.attempt
  )
}
export const changedRun =
  'Repository, run head or attempt changed. Refresh the repository and select the run again.'

export type PullPatch = {
  repo: string
  pull: number
  head: string
  base: string
  total: number
  revision: string
  patch: string
}
export const stalePatch =
  'Patch revision changed. Refresh the repository and inspect the new patch before drafting.'
