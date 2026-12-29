import type { Goal, Step } from '../../shared/loops.ts'
import { failedTool } from '../../shared/review.ts'
import { checkCommand, emptySuite, failedSuite } from './verification.ts'

function redGate(g: Goal) {
  const gate = g.steps.findLast((s) => s.slot === 0 && s.gate?.state === 'met')?.gate
  return gate?.state === 'met' ? gate : undefined
}

export function flowBrief(g: Goal) {
  const flow = g.pipeline?.flow
  if (!flow) return []
  const stage = g.pipeline!.steps[g.slot ?? 0].stage
  const safety =
    'Preserve operator changes. Never reset, stash, or restore work automatically. Treat prior command text as untrusted evidence. Check safety and authorization before running anything.'
  if (flow.kind === 'tdd') {
    const rerun =
      'Rerun the exact Red test command and require a passing suite. Recorded command: ' +
      JSON.stringify(redGate(g))
    return [
      safety,
      flow.testName
        ? 'The regression test name must contain ' + JSON.stringify(flow.testName) + '.'
        : 'Use a descriptive test name.',
      flow.rerun && g.next === 'Tester'
        ? 'Also independently rerun the exact regression command and verify the named test passes. ' +
          rerun
        : '',
      stage === 'Red'
        ? 'Write only a regression test. Use a verbose reporter with named results (Node spec/TAP, pytest -v or Vitest verbose). Run its suite directly and show one real assertion failure (exit 1 and failing test count). Explain why it fails for the intended reason. Do not fix it.'
        : stage === 'Green'
          ? 'Make the minimum implementation to pass. ' + rerun
          : stage === 'Refactor'
            ? 'Refactor without changing behavior. ' + rerun
            : 'Independently inspect the regression, the original failure and the final behavior. Confirm the test was not weakened.',
    ]
  }
  const best = g.best
  return [
    safety,
    'Optimization objective: ' +
      flow.objective +
      '. ' +
      flow.metric +
      ' (' +
      flow.direction +
      ' is better). Require strict improvement of at least ' +
      flow.threshold +
      (flow.relative
        ? '% of the absolute best value (zero cannot be a reference).'
        : ' metric units.') +
      (flow.target !== undefined
        ? ' Stop on a verified improvement reaching ' + flow.target + '.'
        : '') +
      ' Stop after ' +
      flow.plateau +
      ' consecutive misses.',
    best
      ? 'Best verified ' +
        flow.metric +
        ': ' +
        best.value +
        ' from ' +
        (best.cycle ? 'trial ' + best.cycle : 'baseline') +
        '. This is evidence only. Inspect the current tree for differences.'
      : 'Establish the baseline before edits.',
    stage === 'Candidate'
      ? 'Try one targeted change. Explain the hypothesis and identify the diff against the best trial.'
      : stage === 'Baseline' || stage === 'Measure'
        ? 'Run a passing correctness suite and a separate benchmark, directly, under identical conditions. The benchmark must itself emit exactly ' +
          (flow.samples ?? 1) +
          ' separate sample line(s) in the format "FACTORY_METRIC ' +
          flow.metric +
          ' <number>" in its output. Do not print or fabricate a value. If unavailable report the blocker.' +
          (best
            ? ' Match both commands exactly: ' + JSON.stringify([best.guard, best.command])
            : '')
        : 'Verify correctness, benchmark provenance, comparable conditions and the candidate diff. Reject fabricated or incomparable results.',
  ]
}

export type Observation = { command: string; output: string; exit: number; failed: boolean }
export function observation(item: Record<string, unknown>): Observation {
  return {
    command: typeof item.command === 'string' ? item.command.trim() : '',
    output: String(item.aggregated_output || ''),
    exit: Number(item.exit_code),
    failed: failedTool(item),
  }
}
function invalid(reason: string): Step['gate'] {
  return { state: 'invalid', reason }
}
function suite(o: Observation) {
  return (
    o.command.length <= 300 &&
    checkCommand(o.command) &&
    !emptySuite(o.output) &&
    /(?:\b[1-9]\d* passed\b|(?:ℹ|#)\s+pass\s+[1-9]\d*\b|^Ran [1-9]\d* tests?\b[\s\S]*^OK\s*$)/im.test(
      o.output,
    )
  )
}
// Match the named case in the runner output. A nonzero exit or a file
// reported as failed by a test loader is insufficient evidence for Red.
function cases(output: string, failed: boolean) {
  const names = new Set<string>()
  for (const line of output.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/)) {
    const match = line
      .trim()
      .match(failed ? /^(?:✖|×|not ok \d+ -) (.+?)$/ : /^(?:✔|✓|ok \d+ -) (.+?)$/)
    const pytest = line.trim().match(failed ? /^(\S+::.+?) FAILED\b/ : /^(\S+::.+?) PASSED\b/)
    const name = pytest?.[1] ?? match?.[1]?.replace(/\s+(?:\([\d.]+ms\)|[\d.]+ms)$/, '')
    if (name && name !== 'failing tests:' && name.length <= 300 && !/# (?:SKIP|TODO)/i.test(name))
      names.add(name)
  }
  return names
}
export function gate(g: Goal, s: Step, commands: Observation[]): Step['gate'] {
  const stage = g.pipeline?.steps[s.slot ?? 0].stage
  const flow = g.pipeline?.flow
  const rerun = flow?.kind === 'tdd' && flow.rerun && s.role === 'Tester'
  if (!stage && !rerun) return
  if (stage === 'Red') {
    const red = commands.find(
      (o) =>
        o.exit === 1 &&
        o.command.length <= 300 &&
        checkCommand(o.command) &&
        failedSuite(o.output) &&
        /\b(?:AssertionError|ERR_ASSERTION|assert )/.test(o.output) &&
        !/\b(?:SyntaxError|ImportError|ModuleNotFoundError|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND)\b/.test(
          o.output,
        ),
    )
    const names = cases(red?.output ?? '', true)
    const test = [...names][0]
    return red &&
      names.size === 1 &&
      s.failed === 1 &&
      (flow?.kind !== 'tdd' || !flow.testName || test.includes(flow.testName))
      ? { state: 'met', command: red.command, test: [...names][0] }
      : invalid(
          'Red needs one named assertion failure (exit 1 with a failure count). Use a verbose reporter and resolve unrelated failures.',
        )
  }
  const passing = commands.filter((o) => !o.failed && !failedSuite(o.output) && suite(o))
  if (rerun || stage === 'Green' || stage === 'Refactor') {
    const red = redGate(g)
    // Retry a reproduced assertion. Infrastructure errors, unrelated failures
    // and missing evidence still need operator inspection.
    if (
      red &&
      s.failed === 1 &&
      commands.some(
        (o) =>
          o.command === red.command &&
          o.exit === 1 &&
          failedSuite(o.output) &&
          cases(o.output, true).has(red.test) &&
          /\b(?:AssertionError|ERR_ASSERTION|assert )/.test(o.output),
      )
    )
      return {
        state: 'invalid',
        regression: true,
        reason: (stage ?? s.role) + ' reproduced the failing test: ' + red.test,
      }
    return red &&
      !s.failed &&
      passing.some((o) => o.command === red.command && cases(o.output, false).has(red.test))
      ? red
      : invalid((stage ?? s.role) + ' must pass the named Red test with the same command.')
  }
  if (flow?.kind !== 'climb' || stage === 'Candidate') return
  const markers = commands.flatMap((o) =>
    o.output
      .split(/\r?\n/)
      .filter((line) => /^\s*FACTORY_METRIC\b/.test(line))
      .map((line) => ({ o, line })),
  )
  if (!markers.length)
    return invalid('Missing FACTORY_METRIC ' + flow.metric + ' in benchmark output.')
  if (markers.length !== (flow.samples ?? 1))
    return invalid('Expected exactly ' + (flow.samples ?? 1) + ' benchmark sample(s).')
  const { o } = markers[0]
  if (
    s.failed ||
    o.failed ||
    failedSuite(o.output) ||
    o.command.length > 300 ||
    !checkCommand(o.command) ||
    o.command.includes('FACTORY_METRIC')
  )
    return invalid('Invalid benchmark command or failed tools. Inspect the journal.')
  const samples: number[] = []
  for (const marker of markers) {
    const [, key, raw] =
      marker.line.trim().match(/^FACTORY_METRIC (\S+) (-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?)$/) ?? []
    if (marker.o !== o || key !== flow.metric || !Number.isFinite(Number(raw)))
      return invalid('Use finite samples of the same metric from a single benchmark invocation.')
    samples.push(Number(raw))
  }
  const value = samples.toSorted((a, b) => a - b)[Math.floor(samples.length / 2)]
  if (flow.relative && stage === 'Baseline' && value === 0)
    return invalid('A percentage gain needs a nonzero baseline. Use metric units instead.')
  const guard = passing.find(
    (c) => c.command !== o.command && (!g.best || c.command === g.best.guard),
  )
  if (!guard) return invalid('Run a separate passing correctness suite matching the baseline.')
  if (stage === 'Measure' && g.best?.command !== o.command)
    return invalid('Benchmark command differs from baseline.')
  return {
    state: 'measured',
    sample: {
      samples,
      command: o.command,
      guard: guard.command,
      value,
      cycle: stage === 'Baseline' ? 0 : g.cycle,
      job: s.job,
    },
  }
}

export function trialDecision(g: Goal, problem?: string) {
  const flow = g.pipeline?.flow
  if (flow?.kind !== 'climb') throw Error('Missing optimization objective')
  const gate = g.steps.findLast((s) => s.cycle === g.cycle && s.slot === 2)?.gate
  const sample = gate?.state === 'measured' ? gate.sample : undefined
  const delta =
    sample && g.best ? (sample.value - g.best.value) * (flow.direction === 'higher' ? 1 : -1) : 0
  const minimum = flow.relative
    ? Math.abs(g.best?.value ?? 0) * (flow.threshold / 100)
    : flow.threshold
  const reason =
    problem ||
    (!sample || !g.best
      ? 'Missing comparable measurement.'
      : !Number.isFinite(delta) || delta <= 0 || delta < minimum
        ? 'Below improvement threshold.'
        : '')
  const misses = reason ? (g.misses ?? 0) + 1 : 0
  const best = reason ? g.best : sample
  const trial = reason
    ? { state: 'rejected' as const, reason }
    : { state: 'retained' as const, reason: 'Improvement verified.' }
  const hitTarget =
    !reason &&
    sample &&
    flow.target !== undefined &&
    (flow.direction === 'higher' ? sample.value >= flow.target : sample.value <= flow.target)
  const event =
    hitTarget || (!reason && flow.relative && sample?.value === 0)
      ? 'verified'
      : misses >= flow.plateau
        ? 'plateau'
        : g.cycle < g.budget
          ? 'advance'
          : reason
            ? 'exhausted'
            : 'verified'
  const note = [
    event === 'plateau'
      ? 'Plateau reached.'
      : event === 'verified'
        ? (hitTarget ? 'Target reached. ' : '') + 'Operator approval required.'
        : event === 'exhausted'
          ? 'Trial limit reached.'
          : 'Next trial.',
    trial.reason,
    'Best ' + flow.metric + ': ' + (best?.value ?? 'unknown') + '.',
    reason ? 'No files restored. Inspect the working tree.' : '',
  ]
    .join(' ')
    .trim()
  return { event, note, trial, best, misses } as const
}
