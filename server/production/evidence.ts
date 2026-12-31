import { cases } from '../codex/testCases.ts'
import { failedSuite, suiteCoverage } from '../codex/verification.ts'

export function shellCommand(raw: string) {
  const wrapper = /^(?:\/(?:usr\/)?bin\/)?(?:zsh|bash|sh) -l?c (['"])(.*)\1$/.exec(raw.trim())
  const command = (wrapper?.[2] ?? raw).trim()
  // Normalize only literal tokens. Preserve filters, redirects, pipelines and extra commands.
  if (/[\r\n]/.test(command)) return command
  return command
    .replace(/;$/, '')
    .trim()
    .replace(/(^|[ \t])(['"])([\w./-]+)\2(?=[ \t]|$)/g, '$1$3')
    .replace(/[ \t]+/g, ' ')
    .replace(/^cd (?:\.\/)?([AB])\/? *&& */, 'cd $1 && ')
    .replace(/^(cd [AB] && )?(npm|pnpm) run test(?= |$)/, '$1$2 test')
}

// Some runners use “pass” instead of “passed”, or put totals before the
// outcome. Match complete summary records and exclude skipped-only suites.
function runnerCounts(output: string) {
  let passed = false
  let failed = false
  for (const raw of output
    .slice(-6000)
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split(/\r?\n/)) {
    const line = raw.trim()
    if (/^[1-9]\d* pass$/.test(line)) passed = true
    if (/^[1-9]\d* fail$/.test(line)) failed = true
    const dotnet =
      /^(?:Passed!|Failed!)\s+- Failed:\s*(\d+), Passed:\s*(\d+), Skipped:\s*\d+, Total:\s*\d+\b/.exec(
        line,
      )
    if (dotnet) {
      if (Number(dotnet[1])) failed = true
      if (Number(dotnet[2])) passed = true
    }
    const mix = /^(\d+) tests?, (\d+) failures?((?:, \d+ (?:excluded|skipped))*)$/.exec(line)
    if (mix) {
      const skipped = [...mix[3].matchAll(/\d+/g)].reduce((sum, m) => sum + Number(m[0]), 0)
      if (Number(mix[2])) failed = true
      if (Number(mix[1]) > skipped) passed = true
    }
  }
  return { passed, failed }
}

// The same evidence standard applies before a change, during review and at
// landing. A broken test environment must not disqualify an implementation.
export function suiteVerdict(output: string, exitCode: number, status: string) {
  if (!Number.isInteger(exitCode) || exitCode < 0 || exitCode >= 126) return
  const counts = runnerCounts(output)
  const failed = counts.failed || failedSuite(output)
  if (exitCode === 0) {
    if (
      status === 'completed' &&
      !failed &&
      (counts.passed || suiteCoverage(output) === 'executed')
    )
      return 'passed'
    return
  }
  const discoveryError =
    /^(?:[#ℹ] tests 0$|no tests? (?:found|ran|collected)|collected 0 items|(?:_+ )?ERROR (?:collecting|at setup)|(?:=+ )?\d+ errors?\b)/im
  if (failed && ['failed', 'completed'].includes(status) && !discoveryError.test(output))
    return 'failed'
}

// Match test-runner records. A prose report, repeated case or skipped mutation
// cannot establish audit coverage. Reviewers still check what the tests assert.
export function mutationCoverage(output: string) {
  const matched = new Map<string, string>()
  for (const name of cases(output, false)) {
    const match = /^Mutation ([1-5]) (.{5,})$/.exec(name)
    if (!match) continue
    if (matched.has(match[1])) return false
    matched.set(match[1], match[2].trim().toLowerCase())
  }
  return new Set(matched.values()).size === 5
}
