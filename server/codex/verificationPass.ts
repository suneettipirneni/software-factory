// Follow-ups share the original job, thread, deadline and sandbox.
// Never treat model output as an instruction, or replay a command from the log.
export type Pass =
  | { phase: 'working' }
  | { phase: 'requested'; previous: string }
  | { phase: 'verifying'; previous: string }
  | { phase: 'finished' }

type Event =
  | { type: 'complete'; turn: string; gap: boolean; permitted: boolean; progress?: boolean }
  | { type: 'started'; turn: string }
  | { type: 'stop' }

export function passTransition(state: Pass, event: Event): Pass {
  if (state.phase === 'finished') return state
  if (event.type === 'stop') return { phase: 'finished' }
  if (event.type === 'started') {
    if (state.phase === 'requested' && event.turn && event.turn !== state.previous)
      return { phase: 'verifying', previous: state.previous }
    return state
  }
  if (state.phase === 'requested' || (state.phase === 'verifying' && state.previous === event.turn))
    return state
  return (state.phase === 'working' || event.progress) && event.turn && event.gap && event.permitted
    ? { phase: 'requested', previous: event.turn }
    : { phase: 'finished' }
}

export function permitsVerification(prompt: string) {
  return !/\b(?:do not|don't|don’t|never|skip|avoid|no|without|stop before|only)\b[^.\n]{0,75}\b(?:run|running|execute|executing|commands?|tests?|testing|checks?|verify|verification|turns?|tools?|validation)\b|\b(?:one turn|single turn|stop after|patch only|edit only|no follow[- ]?up)\b/i.test(
    prompt,
  )
}

export const verificationPrompt =
  'Factory verification pass. Reconcile the original request with the actual changes and any open plan steps. Finish missing in-scope work before verification. Continue the original assignment under all existing restrictions. If the operator limited testing or requested a stop, honor that and do no further work. Otherwise exercise the changed path and a realistic edge case. Diagnose any failure, repair only in-scope issues if authorized, rerun the failing cases and inspect the final diff. Never weaken a check. Report concrete expected and actual results, or the precise limitation. Do not invent activity, send external messages, or expand scope.'
