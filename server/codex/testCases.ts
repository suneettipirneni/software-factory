import { caseLimit, type SuiteResult } from '../../shared/rechecks.ts'

// Match the named case in the runner output. A nonzero exit or a file
// reported as failed by a test loader is insufficient evidence for Red.
export function cases(output: string, failed: boolean) {
  const names = new Set<string>()
  const skipped = new Set<string>()
  for (const line of output.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/)) {
    if (!failed) {
      const skip = line.trim().match(/^(?:﹣|✔|✓|(?:not )?ok \d+ -) (.+?)\s+# (?:SKIP|TODO)\b/i)
      const pytestSkip = line.trim().match(/^(\S+::.+?) (?:SKIPPED|XFAIL|XPASS)\b/)
      const omitted = pytestSkip?.[1] ?? skip?.[1]?.replace(/\s+(?:\([\d.]+ms\)|[\d.]+ms)$/, '')
      if (omitted) skipped.add(omitted)
    }
    const match = line
      .trim()
      .match(failed ? /^(?:✖|×|not ok \d+ -) (.+?)$/ : /^(?:✔|✓|ok \d+ -) (.+?)$/)
    const pytest = line.trim().match(failed ? /^(\S+::.+?) FAILED\b/ : /^(\S+::.+?) PASSED\b/)
    const name = pytest?.[1] ?? match?.[1]?.replace(/\s+(?:\([\d.]+ms\)|[\d.]+ms)$/, '')
    if (name && name !== 'failing tests:' && name.length <= 300 && !/# (?:SKIP|TODO)/i.test(name))
      names.add(name)
  }
  for (const name of skipped) names.delete(name)
  return names
}

export function suiteResult(
  command: string,
  output: string,
  failed: boolean,
  excerpt: string,
  expected?: string[],
): SuiteResult {
  if (!failed) {
    // Keep evidence only for outstanding obligations, never every passing name.
    const names = expected && cases(output, false)
    const matched = expected?.filter((name) => names?.has(name))
    return { command, state: 'passed', ...(matched?.length ? { cases: matched } : {}) }
  }
  const names = cases(output, true)
  return {
    command,
    state: 'failed',
    ...(names.size ? { cases: [...names].slice(0, caseLimit) } : {}),
    ...(names.size > caseLimit ? { overflow: true as const } : {}),
    // Preserve the assertion after later diagnostics evict the rolling evidence.
    excerpt: excerpt.length > 600 ? excerpt.slice(0, 400) + '\n…\n' + excerpt.slice(-190) : excerpt,
  }
}
