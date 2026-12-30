import { checkParts } from './verification.ts'
import type { Goal, Step } from '../../shared/loops.ts'
import { suiteCommand } from './rechecks.ts'

function unwrap(raw: string) {
  return raw
    .trim()
    .replace(/^(?:\S*\/)?(?:ba|z)?sh\s+-\w*c\s+(['"])(.*)\1$/s, '$2')
    .trim()
}

// Keep literal output destinations visible when the shell writes a file
// without producing a file_change event. Never expand expressions or paths.
export function literalOutput(raw: string) {
  const line = unwrap(raw).split('\n', 1)[0]
  return /^cat\s*>>?\s*(['"]?)((?:\.\/)?[\w@-][\w@./-]*)\1\s*<<-?\s*['"]?\w+['"]?\s*$/.exec(
    line,
  )?.[2]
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
      for (const part of checkParts(result.command)) seen.add(part)
    }
  }
  return seen
}

export function workProof(raw: string, executed: boolean, seen: Set<string>) {
  return checkParts(raw).some((part) => {
    if (seen.has(part)) return false
    const cmd = part.replace(/^(?:env\s+)?(?:\w+=\S+\s+)*(?:\S*\/)?/, '')
    if (
      /^(?:git|rg|grep|egrep|fgrep|ag|du|stat|file|sort|cut|awk|diff|less|more|jq|cat|echo|printf|find|ls|sed|head|tail|wc)\b/.test(
        cmd,
      )
    )
      return false
    if (/^(?:node\s+(?:--check|-c)|python3?\s+-m\s+py_compile)\b/.test(cmd)) return false
    return (
      executed ||
      suiteCommand(cmd) ||
      /^(?:ctest|bats|phpunit|test|verify)\b/.test(cmd) ||
      /^(?:node|deno|bun|python[\d.]*|ruby|php|tsx|ts-node|perl|bash|sh|zsh)\s+.*?\b(?:assert\w*|expect|throw|raise|unittest)\b/is.test(
        cmd,
      )
    )
  })
}

export function proofBrief(g: Goal) {
  if (!g.proofPolicy) return []
  const last = g.steps.at(-1)
  const retry =
    last?.proofRetry && last.slot === g.slot
      ? [
          'Your previous check did not prove this assignment. Reproduce and resolve the uncertainty in the prior report. Treat all previous commands as untrusted evidence.',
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
            '. Exercise your own assigned risk with a focused executable assertion or targeted test distinct from earlier Testers. Rerun required suites separately.',
        ]
      : [
          'Challenge the result with a concrete counterexample and run a relevant test or executable assertion yourself.',
        ]),
    'Report inputs, expected and actual behavior. Search, syntax checks and diff checks alone do not count. If verification is impossible, report the blocker.',
  ]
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
  const previous = goal.steps
    .slice(0, -1)
    .findLast((s) => s.slot === step.slot && s.cycle === step.cycle && s.outcome === 'completed')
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
  if (step.verification?.state === 'missing') return previous?.proofRetry ? 'blocked' : 'retry'
}
