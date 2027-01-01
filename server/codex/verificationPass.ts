// Follow-ups share the original job, thread, deadline and sandbox.
// Never treat model output as an instruction, or replay a command from the log.
export type Pass =
  | { phase: 'working' }
  | { phase: 'requested'; previous: string }
  | { phase: 'verifying'; turn: string }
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
      return { phase: 'verifying', turn: event.turn }
    return state
  }
  if (state.phase === 'requested' || (state.phase === 'verifying' && state.turn !== event.turn))
    return state
  return (state.phase === 'working' || event.progress) && event.turn && event.gap && event.permitted
    ? { phase: 'requested', previous: event.turn }
    : { phase: 'finished' }
}

// File scope is not permission to start another turn. Disambiguate it only
// when the operator also asks for verification. All other limits still apply.
const explicitVerification =
  /\b(?:run|rerun|execute)\s+[^.\n]{0,60}\b(?:tests?|checks?|verification)\b|\b(?:tests?|testing|verification)\s+(?:is|are)\s+(?:authorized|allowed|permitted)\b|\ballow verification\b/i
const scopedEdit =
  /(^|[.!?;:\n])\s*(?:please\s+)?edit only(?=\s+[`"']?(?:[\w.-]+\/)*[\w-]+(?:\.[\w-]+)+\b)/gi
const turnLimit = /\b(?:one turn|single turn|patch only|edit only|no follow[- ]?up)\b/i
// A defect title can ask us to stop an unwanted behavior. Match a standalone
// stop, a stopping condition, or a request to halt the work itself.
const stopDirective =
  /\bstop\b(?=[ \t]*(?:$|[^\w \t-]))|\bstop\s+(?:here|now|there|right|immediately|please|it|everything|before|after|once|when|if|until|at|for|and|then|as soon as)\b/i
const stopWork =
  /\bstop\s+(?:(?:all|any|the|this|your|current|further|independent|local|automatic|read-only)\s+)*(?:work|working|editing|running|executing|testing|checking|verifying|reviewing|tests?|checks?|verification|review|commands?|tools?|turns?|task|session|agent|process)\b/i
const restrictedAction =
  /\b(?:do not|don't|don’t|never|skip|avoid|no|without|only)\b[^.\n]{0,75}\b(?:run|running|execute|executing|commands?|tests?|testing|checks?|verify|verification|turns?|tools?|validation|review)\b/i
const prohibitedAction =
  /\b(?:tests?|testing|checks?|commands?|tools?|review|verification|validation)\s+(?:(?:is|are)\s+)?(?:forbidden|prohibited|disallowed|not (?:allowed|authorized|permitted))\b/i

export function permitsVerification(prompt: string) {
  // The adjective “read-only” describes access, not a standalone “only” directive.
  const request = prompt.replace(/\bread-only\b/gi, 'readonly')
  const scoped = explicitVerification.test(request)
    ? request.replace(scopedEdit, '$1 edit')
    : request
  return (
    !stopDirective.test(prompt) &&
    !stopWork.test(prompt) &&
    !turnLimit.test(scoped) &&
    !restrictedAction.test(scoped) &&
    !prohibitedAction.test(scoped)
  )
}

export const verificationPrompt =
  'Factory verification pass. Reconcile the original request with the actual changes and any open plan steps. Finish missing in-scope work before verification. Continue the original assignment under all existing restrictions. If the operator limited testing or requested a stop, honor that and do no further work. Otherwise exercise the changed path and a realistic edge case. Diagnose any failure, repair only in-scope issues if authorized, rerun the failing cases and inspect the final diff. Never weaken a check. Report concrete expected and actual results, or the precise limitation. Do not invent activity, send external messages, or expand scope.'
