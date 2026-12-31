import { cases } from '../codex/testCases.ts'
import { failedSuite, suiteCoverage } from '../codex/verification.ts'

export function shellCommand(raw: string) {
  const wrapper = /^\/bin\/(?:zsh|bash|sh) -l?c (['"])(.*)\1$/.exec(raw)
  return wrapper?.[2] ?? raw
}

// The same evidence standard applies before a change, during review and at
// landing. A broken test environment must not disqualify an implementation.
export function suiteVerdict(output: string, exitCode: number, status: string) {
  if (!Number.isInteger(exitCode) || exitCode < 0 || exitCode >= 126) return
  const failed = failedSuite(output)
  if (exitCode === 0) {
    if (status === 'completed' && !failed && suiteCoverage(output) === 'executed') return 'passed'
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
