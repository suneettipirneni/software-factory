import { failedTool } from '../../shared/review.ts'
import { suiteCommand } from './rechecks.ts'

// This is only a signal to seek a fresh read-only opinion. Quoted inline
// programs may mention an assertion without executing it, so matching their
// text must never count as a successful check or clear a suite failure.
function assertionText(command: string) {
  const calls = command.match(/\b(?:assert(?:\.\w+)*|expect)\s*\([^;\r\n]{1,500}\)/g)
  return calls?.at(-1)
}
// A sandbox refusal never proves a check. Only classify standalone inline
// Node probes here. Keep test runners on the failed-suite repair path.
export function deniedInlineProbe(item: Record<string, unknown>) {
  const command = item.command
  return (
    item.status === 'failed' &&
    item.exit_code === 1 &&
    item.aggregated_output === 'Command denied by sandbox' &&
    typeof command === 'string' &&
    /^\/bin\/(?:zsh|bash|sh) -l?c "node(?: --input-type=module)? <<'EOF'\n/.test(command) &&
    command.indexOf('\nEOF') === command.length - 5 &&
    command.endsWith('\nEOF"') &&
    !!assertionText(command) &&
    !suiteCommand(command)
  )
}

type State =
  | { phase: 'initial' }
  | { phase: 'failed'; assertion: string; started: Map<string, string> }
  | { phase: 'rechecked' }
export function probeRecheck() {
  let state: State = { phase: 'initial' }
  return {
    start(id: string, command: string) {
      if (state.phase === 'failed' && id && typeof command === 'string')
        state.started.set(id, command.trim())
    },
    finish(item: Record<string, unknown>, eligible: boolean) {
      const { id, command } = item
      if (typeof id !== 'string' || typeof command !== 'string') return
      const fresh = state.phase === 'failed' && state.started.get(id) === command.trim()
      if (state.phase === 'failed') state.started.delete(id)
      if (!eligible || suiteCommand(command)) return
      const assertion = assertionText(command)
      if (!assertion) return
      if (state.phase === 'initial' && item.exit_code === 1)
        state = { phase: 'failed', assertion, started: new Map() }
      else if (
        state.phase === 'failed' &&
        fresh &&
        !failedTool(item) &&
        state.assertion === assertion
      )
        state = { phase: 'rechecked' }
    },
    needsRetry() {
      return state.phase === 'rechecked'
    },
  }
}
