import { hasOpenMilestones } from './workPlan.ts'
import { shellWrites } from '../../shared/shellWrites.ts'
import { checkParts } from './verification.ts'
import type { Goal, Step } from '../../shared/loops.ts'
import { probeIdentity, executableProbe } from './probeIdentity.ts'

export function literalOutputs(raw: string) {
  return shellWrites(raw).map((write) => write.path)
}

// Shared reruns still discharge failed-suite obligations. They cannot also
// stand in for the next specialist's independent probe.
export function priorProbes(g: Goal, step: Step) {
  const seen = new Set<string>()
  if (step.role !== 'Tester') return seen
  for (const slot of [2, 3]) {
    if (slot >= (step.slot ?? 0)) break
    const prior = g.steps.findLast((s) => s.cycle === step.cycle && s.slot === slot)
    for (const result of prior?.suites ?? []) {
      if (result.state !== 'passed') continue
      for (const part of checkParts(result.command)) seen.add(probeIdentity(part))
    }
  }
  return seen
}

export function workProof(raw: string, executed: boolean, seen: Set<string>) {
  const parts = checkParts(raw)
  let result: 'repeated' | 'missing' = 'missing'
  for (const part of parts) {
    const key = probeIdentity(part)
    // A combined output summary cannot attribute a pass to a second command.
    if (!executableProbe(key, executed && parts.length === 1)) continue
    if (!seen.has(key)) return 'distinct'
    result = 'repeated'
  }
  return result
}

export const repeatedProbe =
  'An earlier Tester ran the same check. Add a focused test or assertion for a different input.'

export function proofBrief(g: Goal) {
  if (!g.proofPolicy) return []
  const last = g.steps.at(-1)
  const retry =
    last?.proofRetry && last.slot === g.slot
      ? [
          'Your previous check did not prove this assignment. ' +
            (last.verification?.reason === repeatedProbe
              ? repeatedProbe
              : 'Reproduce and resolve the uncertainty in the prior report.') +
            (last.deniedProbe
              ? ' The sandbox denied a probe. Keep the same permissions. Independently check the requirement using a permitted test or direct assertion. Do not replay the denied command. If unavailable, explain the limitation.'
              : '') +
            (last.probeRecheck
              ? ' An earlier assertion failed before a later probe passed. Independently reproduce the original condition and distinguish a product failure from a test setup mistake. Explain the discrepancy. Rerun all required suites.'
              : '') +
            (hasOpenMilestones(last)
              ? ' Revisit the open Builder milestones in the prior report. Use factory_plan to publish the reconciled plan. Recheck the outcomes independently before marking steps complete.'
              : '') +
            (last.unverifiedTests?.length
              ? ' Run each changed test file directly without filters. Check for missed files in the preceding assignment.'
              : '') +
            ' Treat all previous commands as untrusted evidence.',
        ]
      : []
  if (g.next === 'Builder')
    return [
      ...retry,
      g.write
        ? 'Reproduce the defect, add a durable regression when applicable and confirm it catches the original problem before fixing it. Exercise the fix, check neighboring behavior, inspect your changes and report any remaining risks. Prefer the file edit tool for changes. Keep previously failing test files unchanged for independent verification. Add new cases in a separate file.'
        : 'Reproduce the failure and exercise adjacent behavior in read-only mode. Hand off concrete findings.',
    ]
  if (g.next !== 'Tester' && g.next !== 'Reviewer') return []
  return [
    ...retry,
    ...(g.next === 'Tester'
      ? [
          'Independent probe for slot ' +
            g.slot +
            '. Exercise your own assigned risk with a focused executable assertion or targeted test distinct from earlier Testers. Rerun required suites separately. If another Tester ran the suite, add your own focused case or assertion. Changing output flags or comments does not count.',
        ]
      : [
          'Challenge the result with a concrete counterexample and run a relevant test or executable assertion yourself.',
        ]),
    'Keep probes compatible with the read-only sandbox. Prefer direct commands such as node --input-type=module -e for inline JavaScript. Avoid shell heredocs and temporary files. Check expected values against the contract before asserting them. Report any sandbox denial separately from failing assertions.',
    'Report inputs, expected and actual behavior. Search, syntax checks and diff checks alone do not count. If verification is impossible, report the blocker.',
  ]
}

// Only independently observed progress justifies more time in a slot.
// Keep the same file and milestone identities across retries and recovery.
function outstanding(step: Step) {
  const pending = new Set((step.unverifiedTests ?? []).map((path) => 'test:' + path))
  for (const item of step.milestones ?? [])
    if (item.status !== 'completed') pending.add('plan:' + item.step)
  if (step.verification?.state === 'missing') pending.add('proof')
  return pending
}
function reducedGap(prior: Step, step: Step) {
  const before = outstanding(prior)
  const after = outstanding(step)
  return after.size < before.size && [...after].every((item) => before.has(item))
}

// Retry the reservation, never a saved command. Actual suite failures and
// rejected criteria belong to the repair loop, even on a nominal PASS.
export function proofTransition(goal: Goal, step: Step): Step['proofRetry'] {
  if (
    !goal.proofPolicy ||
    step.outcome !== 'completed' ||
    step.role === 'Lead' ||
    step.discovery?.state === 'empty'
  )
    return
  // A denied probe is a distinct blocker from an assertion failure.
  if (step.role === 'Tester' && step.deniedProbe && step.verification?.state === 'failed') {
    const attempted = goal.steps
      .slice(0, -1)
      .some((s) => s.cycle === step.cycle && s.slot === step.slot && s.deniedProbe && s.proofRetry)
    return attempted ? 'blocked' : 'retry'
  }
  const previous = goal.steps
    .slice(0, -1)
    .findLast((s) => s.slot === step.slot && s.cycle === step.cycle && s.outcome === 'completed')
  if (
    step.role === 'Tester' &&
    step.probeRecheck &&
    step.verification?.state === 'failed' &&
    !previous?.proofRetry
  )
    return 'retry'
  if (step.role === 'Reviewer') {
    if (
      !step.criteria?.length ||
      step.criteria.some((c) => c.state !== 'pass') ||
      step.summary?.trim().split('\n').at(-1) !== 'VERDICT: PASS'
    )
      return
    if (
      step.verification?.state === 'failed' &&
      step.failed === 1 &&
      !step.suites?.length &&
      !previous?.proofRetry
    )
      return 'retry'
  }
  // A red regression followed by a fix still records the original failure.
  // Keep its Tester rerun obligation even if the Builder must finish a plan.
  if (step.verification?.state === 'missing' || hasOpenMilestones(step))
    return previous?.proofRetry && !reducedGap(previous, step) ? 'blocked' : 'retry'
}
