import { failureSuite, standaloneSuite } from './suiteInvocation.ts'
import { sessionCode } from './sessionCode.ts'
import type { Goal, GoalGuide } from './loops.ts'

export type Criterion = { state: 'missing' } | { state: 'pass' | 'fail'; evidence: string }
export function gapLine(number: number, row: Criterion) {
  return 'Criterion ' + number + ' · ' + (row.state === 'fail' ? row.evidence : 'Missing evidence')
}

export const caseLimit = 64
export type SuiteResult = {
  command: string
  state: 'failed' | 'passed'
  excerpt?: string
  // Failed names, or the subset of prior failures explicitly passed in this invocation.
  cases?: string[]
  overflow?: true
}

type Attempt = { cycle: number; job: string; agent: string; id: number }
type Retry = {
  cases?: string[]
  overflow?: true
  excerpt?: string
  command: string
  slot: number
  failure: Attempt
} & (
  | { phase: 'required'; missing?: string[]; incomplete?: Attempt }
  | { phase: 'cleared'; pass: Attempt }
)

// A different Tester in the same pipeline cannot clear another slot's failure.
// Ignore interrupted attempts even if their partial journal includes a pass.
export function suiteRetries(g: Goal) {
  const retries = new Map<string, Retry>()
  // Planning, building and review can flag regressions. Only Tester can certify a repair.
  const firstTester = g.pipeline?.steps.findIndex((s) => s.role === 'Tester') ?? 0
  // A new checkout observation invalidates every earlier pass, including
  // passes from this cycle. Keep all original failures and named cases.
  const cutoff = g.verificationRetry
    ? g.steps.findIndex((s) => s.job === g.verificationRetry?.job)
    : -1
  for (const [index, step] of g.steps.entries()) {
    const discovers =
      step.role === 'Builder' ||
      step.role === 'Reviewer' ||
      (step.role === 'Lead' && g.baselinePolicy === 'observed-v2')
    if ((!discovers && step.role !== 'Tester') || step.outcome !== 'completed') continue
    const slot = discovers ? firstTester : g.pipeline ? step.slot : 0
    if (slot === undefined) continue
    const attempt = {
      cycle: step.cycle,
      job: step.job,
      agent: step.agent || step.role,
      id: step.id,
    }
    for (const { command: raw, state, excerpt, cases, overflow } of step.suites ?? []) {
      const command = state === 'failed' ? failureSuite(raw, !!cases?.length) : standaloneSuite(raw)
      const key = slot + ':' + command
      const prior = retries.get(key)
      if (state === 'failed') {
        // A new failure must not hide earlier unresolved assertions, even after restart.
        const open = prior?.phase === 'required' ? prior : undefined
        const names = [...new Set([...(open?.cases ?? []), ...(cases ?? [])])]
        retries.set(key, {
          phase: 'required',
          command,
          slot,
          failure: attempt,
          excerpt,
          ...(names.length ? { cases: names.slice(0, caseLimit) } : {}),
          ...(overflow || open?.overflow || names.length > caseLimit
            ? { overflow: true as const }
            : {}),
        })
      } else if (
        index > cutoff &&
        !discovers &&
        state === 'passed' &&
        prior?.phase === 'required' &&
        // A correction can undo a fix. Carry the original failing cases into
        // the next build, but never carry its predecessor's passing evidence.
        (g.baselinePolicy !== 'observed-v2' || step.cycle === g.cycle) &&
        step.cycle >= prior.failure.cycle &&
        step.job !== prior.failure.job &&
        step.failed === 0 &&
        // An incomplete slot can still have verified other suites.
        (step.verification?.state === 'checked' || step.verification?.state === 'incomplete') &&
        step.summary?.trim()
      ) {
        // Require one clean run covering the entire set. Never combine partial runs.
        const missing = prior.cases?.filter((name) => !cases?.includes(name))
        if (missing?.length || prior.overflow)
          retries.set(key, { ...prior, missing, incomplete: attempt })
        else
          retries.set(key, {
            phase: 'cleared',
            command,
            slot,
            failure: prior.failure,
            excerpt: prior.excerpt,
            cases: prior.cases,
            pass: attempt,
          })
      }
    }
  }
  return [...retries.values()]
}

export function pendingSuites(g: Goal) {
  return suiteRetries(g).flatMap((r) =>
    r.phase === 'required'
      ? [
          {
            command: r.command,
            slot: r.slot,
            cycle: r.failure.cycle,
            failure: r.failure,
            incomplete: r.incomplete,
            cases: r.cases,
            missing: r.missing,
            overflow: r.overflow,
          },
        ]
      : [],
  )
}

export function latestReview(g: Goal) {
  const review = g.steps.findLast(
    (s) => s.role === 'Reviewer' && s.outcome === 'completed' && s.criteria,
  )
  if (review?.job !== g.verificationRetry?.job) return review
}

export const teamCheckLimit = 4
export const teamCheckLength = 500
export function remainingTeamChecks(g: Goal) {
  return Math.max(0, teamCheckLimit - (g.guides ?? []).filter((guide) => guide.required).length)
}

function originalGuidance(g: Goal, receipt: string, thread: GoalGuide['thread'], text: string) {
  const rows = g.guides ?? []
  const matches = rows.filter((r) => r.receipt === receipt)
  const original = matches[0]
  if (
    matches.length !== 1 ||
    original.thread !== thread ||
    original.retry ||
    original.blockerId ||
    original.revision ||
    original.required ||
    original.promotes ||
    rows.filter((r) => r.index === original.index).length !== 1 ||
    g.steps.filter((s) => s.job === original.job).length !== 1 ||
    !text?.trim() ||
    g.feedback[original.index] !== text
  )
    return
  return original
}

// Only coalesce receipts that still identify the exact original instruction.
export function promotedFrom(g: Goal, check: GoalGuide) {
  if (!check.required || !check.promotes || check.promotes === check.receipt) return
  const original = originalGuidance(g, check.promotes, check.thread, g.feedback[check.index])
  if (
    original &&
    original.index < check.index &&
    g.guides?.filter(
      (r) =>
        r.promotes === check.promotes || r.index === check.index || r.receipt === check.receipt,
    ).length === 1
  )
    return original
}

// Promotion appends a check to the current turn. Never change which checks
// an earlier Reviewer was expected to verify or overwrite a guidance receipt.
export function guidePromotion(g: Goal, receipt: string, thread: 'goal' | 'source', text: string) {
  const rows = g.guides ?? []
  const original = originalGuidance(g, receipt, thread, text)
  if (!original) return { phase: 'invalid' } as const
  if (
    rows.some((r) => r.promotes === receipt || (r.required && g.feedback[r.index] === text)) ||
    g.checks.includes(text)
  )
    return { phase: 'required' } as const
  if (text.length > teamCheckLength || !remainingTeamChecks(g)) return { phase: 'limited' } as const
  return { phase: 'eligible', original } as const
}

// The admission brief stays immutable. Check order is the journal order,
// including when a Team request and a delivery revision share a cycle.
export function revisionChecks(g: Goal, cycle = g.cycle, before = g.steps.length) {
  let number = 0
  return (g.guides ?? []).flatMap((guide) => {
    if (guide.required) {
      const index = g.steps.findIndex((s) => s.job === guide.job)
      if (index < 0 || index >= before || g.steps[index].cycle > cycle) return []
      return [
        {
          index: guide.index,
          required: true,
          text: 'Team check ' + ++number + ' · ' + g.feedback[guide.index],
        },
      ]
    }
    if (!guide.revision) return []
    const source = g.steps.find((s) => s.job === guide.job && s.role === 'Reviewer')
    if (!source || source.cycle >= cycle) return []
    return [
      {
        required: false,
        index: guide.index,
        text:
          'Verify all changes requested on ' + sessionCode(source.id) + ' · Cycle ' + source.cycle,
      },
    ]
  })
}
export function acceptanceChecks(g: Goal, cycle = g.cycle, before = g.steps.length) {
  return [...g.checks, ...revisionChecks(g, cycle, before).map((r) => r.text)]
}
