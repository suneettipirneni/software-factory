import { acceptanceChecks, pendingSuites } from '../../shared/rechecks.ts'
import { supportsFactoryFlow } from '../../shared/factoryFlow.ts'
import type { Goal, Step } from '../../shared/loops.ts'

// Only a check whose exit status reaches the shell can qualify. The Reviewer
// still has to assess whether the check actually covers the acceptance criteria.
export function checkCommand(raw: string) {
  return checkParts(raw).length > 0
}

// Codex may serialize one shell argument using adjacent quote segments
// around a literal !. Decode only a single, fully quoted Node probe. No
// expansion, suffix, additional argument or shell evaluation is allowed.
export function inlineNode(raw: string) {
  const wrapper =
    /^\/bin\/(?:zsh|bash|sh) -l?c (?="(?:TZ=[A-Za-z_]+(?:\/[A-Za-z_+-]+)* )?node )/.exec(raw)
  if (!wrapper) return
  let offset = wrapper[0].length
  let command = ''
  const literal = /"((?:[^"\\$`]|\\["\\$`])*)"|'([^']*)'/y
  while (offset < raw.length) {
    literal.lastIndex = offset
    const part = literal.exec(raw)
    if (!part) return
    command += part[2] ?? part[1].replace(/\\(["\\$`])/g, '$1')
    offset = literal.lastIndex
  }
  if (
    /^(?:TZ=[A-Za-z_]+(?:\/[A-Za-z_+-]+)* )?node (?:--[\w-]+(?:=[\w-]+)? )*-e '[^']*'$/.test(
      command,
    )
  )
    return command
}

export function checkParts(raw: string): string[] {
  const inline = inlineNode(raw.trim())
  if (inline) return isCheck(inline) ? [inline] : []
  const command = raw
    .trim()
    .replace(/^(?:\S*\/)?(?:ba|z)?sh\s+-\w*c\s+/, '')
    .replace(/^(['"])(.*)\1$/s, '$2')
    .trim()
    .replace(/;$/, '')
  if (!command) return []
  // Skip quoted arguments when identifying shell sequencing. For "a && b"
  // both exits are required, while "a ; b" only establishes the exit of b.
  const structure = command.replace(/'[^']*'|"[^"]*"/g, (text) => 'x'.repeat(text.length))
  // A background list reports dispatch, not the worker's exit. Keep ordinary
  // descriptor redirects and the foreground && chain eligible.
  if (structure.replace(/&&|&>>?|[<>]&[0-9-]+/g, '').includes('&')) return []
  if (/(?:^|[;\n])\s*(?:if|for|while|until|case)\b/.test(structure)) return []
  const start = Math.max(structure.lastIndexOf(';'), structure.lastIndexOf('\n')) + 1
  const chain = structure.slice(start)
  if (chain.includes('||')) return []
  const pipefail = /(?:^|[;\n])\s*set\s+-[a-z]*o\s+pipefail\s*[;\n]\s*$/.test(
    structure.slice(0, start),
  )
  const checks: string[] = []
  let offset = start
  for (const part of chain.split('&&')) {
    const original = command.slice(offset, offset + part.length).trim()
    offset += part.length + 2
    if ((!part.includes('|') || pipefail) && isCheck(original)) checks.push(original)
  }
  return checks
}

function isCheck(command: string) {
  const executable = command.replace(/^(?:env\s+)?(?:\w+=\S+\s+)*(?:\S*\/)?/, '')
  if (
    !executable ||
    /^(?:[:#]|(?:true|false|pwd|ls|cd|cat|head|tail|echo|printf|sleep|exit|whoami|which|date|uname|find|tree|sed|wc|touch|export|set|help)(?:\s|$))/i.test(
      executable,
    )
  )
    return false
  if (/(?:^|\s)(?:--version|--help|--listTests|--list|--dry-run|-h)(?:\s|$)/.test(executable))
    return false
  if (/^git\s/.test(executable)) {
    // Reading repository metadata or printing a patch is not verification.
    return /^git\s+(?:(?:-C|-c)\s+\S+\s+)*(?:diff\b.*\s--check(?:\s|$)|fsck\b|apply\b.*\s--check(?:\s|$))/.test(
      executable.split(/\s+--\s+/)[0],
    )
  }
  if (/^(?:node|python3?|npm|pnpm|yarn|bun)\s+-v$/.test(executable)) return false
  if (
    /^(?:node|python3?|ruby)\s+-(?:e|c|p)\s+['"]?\s*(?:console\.log\(|print\(|pass\b|process\.exit\(0\)|0\b|true\b)/.test(
      executable,
    )
  )
    return false
  return !/^(?:test\s+(?:true|1|[^\s]+)|\[\s+(?:true|1)\s+\])$/.test(executable)
}

export function failedSuite(output: string) {
  const lines = output.slice(-6000).replace(/\u001b\[[0-9;]*m/g, '')
  return lines.split(/\r?\n/).some((raw) => {
    const line = raw.trim()
    if (/^(?:ℹ|#)\s+fail\s+[1-9]\d*$/i.test(line)) return true
    if (/^test result: FAILED\./i.test(line)) return true
    if (/^FAILED \((?:failures|errors|unexpected successes)=[1-9]\d*/.test(line)) return true
    if (/^FAIL\s+\S+\s+\d+(?:\.\d+)?s$/.test(line)) return true
    if (/^Tests run: \d+,/.test(line)) return /(?:Failures|Errors): [1-9]\d*/.test(line)
    // pytest and Jest can put a passing count ahead of failures.
    return /^(?:Tests?\s*:?\s+|=+\s*)?(?:\d+ (?:passed|skipped|xfailed|xpassed|warnings?|deselected|todo)\s*[,|]\s*)*[1-9]\d* (?:failed|errors?)\b/i.test(
      line,
    )
  })
}

// A multi-package runner can include empty packages alongside real passes.
// Read runner summaries, not arbitrary occurrences of "skipped" in test names.
export function suiteCoverage(output: string): 'unknown' | 'empty' | 'executed' {
  const lines = output
    .slice(-6000)
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split(/\r?\n/)
  let empty = false
  let unittestCount: number | undefined
  for (const raw of lines) {
    const line = raw.trim()
    const unittest = /^Ran (\d+) tests? in /.exec(line)
    if (unittest) unittestCount = Number(unittest[1])
    const ok = /^OK(?: \(skipped=(\d+)\))?$/.exec(line)
    if (ok && unittestCount !== undefined) {
      if (unittestCount > Number(ok[1] ?? 0)) return 'executed'
      empty = true
      unittestCount = undefined
      continue
    }
    const maven = /^Tests run: (\d+), Failures: 0, Errors: 0, Skipped: (\d+)/.exec(line)
    if (maven) {
      if (Number(maven[1]) > Number(maven[2])) return 'executed'
      empty = true
      continue
    }
    if (
      /^(?:ℹ|#)\s+pass\s+[1-9]\d*$/.test(line) ||
      /^ok\s+\S+\s+(?:\(cached\)|[\d.]+s)$/.test(line)
    )
      return 'executed'
    const summary = line.replace(/^(?:test result: ok\.\s*|Tests?:?\s+|=+\s*)/i, '')
    if (
      /^\d+ (?:skipped|passed|ignored|deselected|todo|pending|xfailed|xpassed)\b/i.test(summary)
    ) {
      if (/\b[1-9]\d* passed\b/i.test(summary)) return 'executed'
      empty = true
    }
    if (
      /^(?:(?:ℹ|#)\s+(?:tests|pass)\s+0$|no tests? (?:were |files? )?(?:found|collected|ran|executed)\b|collected 0 items\b|tests?:\s*0 total\b|0 tests? (?:passed|run)\b|ran 0 tests?\b|\d+ tests? skipped\b|\?\s+\S+\s+\[no test files\]$|ok\s+\S+\s+\S+\s+\[no tests to run\]$)/i.test(
        line,
      )
    )
      empty = true
  }
  return empty ? 'empty' : 'unknown'
}

export function emptySuite(output: string) {
  return suiteCoverage(output) === 'empty'
}

// Retries replace attempts for the same slot only, even for identical profiles.
export function testerAttempts(g: Goal) {
  const tests = g.steps.filter((s) => s.role === 'Tester' && s.cycle === g.cycle)
  if (!g.pipeline) return [tests.at(-1)]
  return g.pipeline.steps.flatMap((s, slot) =>
    s.role === 'Tester' ? [tests.findLast((t) => t.slot === slot)] : [],
  )
}

function problem(step: Step) {
  if (step.outcome !== 'completed') return 'turn ' + (step.outcome || 'not completed')
  if (!step.summary?.trim()) return 'missing report'
  if (step.failed !== 0) return step.verification?.reason || 'failed tools'
  if (step.role === 'Tester') {
    if (step.verification)
      return step.verification.state === 'checked' ? undefined : step.verification.reason
    // Pre-upgrade checkpoints only contain commands and bounded excerpts.
    if (!step.commands.some(checkCommand)) return 'no qualifying check'
    if (step.evidence?.some(emptySuite)) return 'no tests executed'
  }
}

function independentJob(g: Goal, step: Step) {
  if (!step.job?.trim()) return 'missing job ID'
  // The completed Reviewer is a copy of the final reservation during advance.
  const matches = g.steps.filter((s) => s.cycle === g.cycle && s.job === step.job)
  const [record] = matches
  if (!record) return
  if (
    matches.length > 1 ||
    record.role !== step.role ||
    record.id !== step.id ||
    record.slot !== step.slot ||
    (step.role === 'Reviewer' && record !== g.steps.at(-1))
  )
    return 'reused another job'
}

export function verificationProblem(g: Goal, reviewer: Step) {
  return verificationResult(g, reviewer).problem
}

export function verificationResult(g: Goal, reviewer: Step) {
  const issue = assessReview(g, reviewer)
  if (!issue) return { phase: 'verified', problem: undefined } as const
  if (typeof issue === 'string') return { phase: 'incomplete', problem: issue } as const
  return issue
}

function assessReview(g: Goal, reviewer: Step) {
  const factory = !!g.factoryFlow
  if (factory) {
    if (!supportsFactoryFlow(g.pipeline)) return 'Unsupported Factory pipeline'
    if (reviewer.role !== 'Reviewer' || reviewer.cycle !== g.cycle)
      return 'Reviewer has no attempt in this cycle'
    const conflict = independentJob(g, reviewer)
    if (conflict) return 'Reviewer · ' + conflict
  }
  const tests = testerAttempts(g)
  if (!tests.length) return 'No Tester assigned'
  const prior = new Set(g.steps.filter((s) => s.cycle !== g.cycle).map((s) => s.job))
  if (prior.has(reviewer.job)) return 'Reviewer reused a prior cycle job'
  const jobs = new Set([reviewer.job])
  for (const [index, tester] of tests.entries()) {
    const name =
      'Tester ' +
      (index + 1) +
      (tester?.agent && tester.agent !== 'Tester' ? ' (' + tester.agent + ')' : '')
    if (!tester) return name + ' has no attempt in this cycle'
    if (factory) {
      const conflict = independentJob(g, tester)
      if (conflict) return name + ' · ' + conflict
    }
    if (prior.has(tester.job)) return name + ' reused a prior cycle job'
    if (jobs.has(tester.job)) return name + ' reused another job'
    jobs.add(tester.job)
    const issue = problem(tester)
    if (issue) return name + ' · ' + issue
  }
  const pending = pendingSuites(g)
  if (pending.length) return rerunProblem(pending[0])
  const issue = problem(reviewer)
  if (issue) return 'Reviewer · ' + issue
  if (factory && reviewer.verification?.state !== 'checked')
    return 'Reviewer · ' + (reviewer.verification?.reason || 'missing executable check')
  if (
    (factory || reviewer.criteria || g.guides?.some((r) => r.revision || r.required)) &&
    reviewer.criteria?.length !== acceptanceChecks(g).length
  )
    return 'Incomplete acceptance evidence'
  const gap = reviewer.criteria?.findIndex(
    (c) => c?.state !== 'pass' || (factory && !c.evidence?.trim()),
  )
  if (gap !== undefined && gap >= 0) {
    const row = reviewer.criteria![gap]
    return {
      phase: row?.state === 'fail' ? 'acceptance' : 'incomplete',
      problem:
        'Criterion ' +
        (gap + 1) +
        ' · ' +
        (row?.state === 'fail' ? row.evidence : 'Missing acceptance evidence'),
    } as const
  }
  const lines = reviewer.summary!.trimEnd().split('\n')
  if (lines.slice(0, -1).some((line) => /^\s*VERDICT:/i.test(line)))
    return 'Reviewer issued conflicting verdicts'
  if (lines.at(-1)?.trim() === 'VERDICT: REVISE') return 'Reviewer requested changes'
  if (lines.at(-1)?.trim() !== 'VERDICT: PASS')
    return 'Reviewer did not end with a standalone verdict'
}

export function rerunProblem(suite: ReturnType<typeof pendingSuites>[number]) {
  if (suite.overflow) return 'Too many failed cases for automatic verification. Inspect the suite.'
  if (suite.missing?.length) return 'Missing named pass · ' + suite.missing[0].slice(0, 180)
  return 'Passing rerun required · ' + suite.command.slice(0, 180)
}
