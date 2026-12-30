import { parseIntent, observation } from '../../shared/intent.ts'
import type { Step } from '../../shared/loops.ts'
import { failedTool } from '../../shared/review.ts'
import { failedSuite } from './verification.ts'

export const baselineInstructions =
  'In ## Baseline, explain what you found. Add exactly one separate line starting "Observed: " followed by 6–160 exact consecutive characters of non-sensitive output from this turn. Use a standalone cat, head, tail, rg, grep, ls, git status/diff/show/ls-files or test command. For example, quote an existing expression or a failed test name. Custom probes (including node -e, heredocs and scripts) are useful to reproduce behavior but cannot supply the Observed line. Describe their findings separately. Do not quote a prompt, command, or previous turn. No quotes or Markdown around the excerpt.'

// This verifies provenance, not the relevance of the quoted observation.
// Accept the shell wrapper Codex records, but not pipelines or command lists.
export function baselineSource(raw: string) {
  const wrapper = raw.trim().match(/^(?:\S*\/)?(?:ba|z)?sh\s+-(?:l?c)\s+(['"])(.+)\1$/)
  const command = (wrapper?.[2] ?? raw).trim()
  if (/[\n\r;`|&<>]|\$\(|(?:^|\s)--(?:help|version)\b/.test(command)) return
  const executable = command.replace(/^(?:\/[^/\s]+)*\//, '')
  if (/^(?:cat|head|tail|rg|grep|ls|git\s+(?:status|diff|show|ls-files))(?:\s|$)/.test(executable))
    return 'inspection'
  if (
    /^(?:(?:npm|pnpm|yarn|bun|cargo|go|dotnet|deno|mix|gradle|mvn)\s+(?:run\s+)?test|node\s+--test|pytest|vitest|jest|playwright\s+test|python3?\s+-m\s+(?:pytest|unittest)|rspec)(?:\s|$)/.test(
      executable,
    )
  )
    return 'test'
}

function eligible(item: Record<string, unknown>) {
  if (typeof item.command !== 'string' || typeof item.aggregated_output !== 'string') return
  const kind = baselineSource(item.command)
  if (!kind) return
  if (!failedTool(item)) return kind
  if (
    kind === 'test' &&
    item.exit_code === 1 &&
    (item.status === 'failed' || !item.status) &&
    failedSuite(item.aggregated_output)
  )
    return kind
}

// Keep CLI text out of Team receipts. A candidate still needs an exact
// excerpt in the final report and must pass the normal journal check.
export function baselineAdvice(events: string[]) {
  let command = 0
  const candidates: string[] = []
  for (const line of events) {
    const { type, item } = JSON.parse(line)
    if (type === 'turn.completed' || type === 'error') break
    if (type !== 'item.completed' || item?.type !== 'command_execution') continue
    command++
    const kind = eligible(item)
    if (
      kind &&
      item.aggregated_output.split(/\r?\n/).some((line: string) => line.trim().length >= 6)
    )
      candidates.push('#' + command + ' (' + kind + ')')
  }
  return (
    '\nPrivate baseline check. ' +
    (candidates.length
      ? 'For Observed: quote 6–160 consecutive non-sensitive output characters from one of these completed commands in execution order: ' +
        candidates.slice(-5).join(', ') +
        '.'
      : 'No eligible output yet. Run a standalone file inspection or test before writing the Observed: line.') +
    ' Describe custom probes separately. Their output cannot supply that line.'
  )
}

export function baselineObservation(
  summary: string | undefined,
  events: string[],
): NonNullable<Step['baseline']> {
  const parsed = parseIntent(summary)
  const excerpt = parsed.phase === 'ready' ? observation(parsed.baseline)?.excerpt : undefined
  if (!excerpt) return { phase: 'missing' }
  let command = 0
  let match: NonNullable<Step['baseline']> = { phase: 'unmatched' }
  for (const line of events) {
    const { type, item } = JSON.parse(line)
    if (type === 'turn.completed' || type === 'error') break
    if (type !== 'item.completed') continue
    // The observation must precede the final report that cites it.
    if (
      item?.type === 'agent_message' &&
      typeof item.text === 'string' &&
      item.text.slice(-7000) === summary
    )
      return match
    if (item?.type !== 'command_execution') continue
    command++
    if (!eligible(item) || !item.aggregated_output.includes(excerpt)) continue
    match = { phase: 'matched', command, exit: item.exit_code }
  }
  return { phase: 'unmatched' }
}
