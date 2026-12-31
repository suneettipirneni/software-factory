import type { TimeBudget } from './measurements.ts'

export type LandingCandidate = {
  id: string
  title: string
  base: string
  verify: string
  patch: string
  budget?: TimeBudget
  audit?: true
}
export const landingPlatforms = ['linux', 'darwin', 'win32'] as const
export type LandingReceipt = {
  batchId: string
  commit: string
  platform: (typeof landingPlatforms)[number]
  command: string
  durationMs: number
  exitCode: number
  output: string
}
export type LandingBatch = {
  id: string
  base: string
  commit: string
  verify: string
  budgets?: TimeBudget[]
  audit?: true
  candidateIds: string[]
  checks: LandingReceipt[]
  status: 'checking' | 'passed' | 'failed' | 'cancelled'
  error?: string
}
export type LandingState = {
  phase: 'idle' | 'checking' | 'ready' | 'cancelled' | 'failed' | 'landed'
  base: string
  branch: string | null
  queue: LandingCandidate[]
  active: LandingBatch | null
  history: LandingBatch[]
  returned: LandingCandidate[]
  tip: string | null
  pending: string[][]
  passed: string[]
  command: string | null
}
