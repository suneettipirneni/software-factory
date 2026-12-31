import { preview } from './preview.ts'
import { learningContext, memoryRequest } from '../../shared/production/learning.ts'
import { suggestedCheck, learning, learn, remember } from './learning.ts'
import type { ProductionState, Ticket } from '../../shared/production/contracts.ts'

// Experience is optional. An unavailable memory file must never turn a
// completed Git operation into a reported failure or block ordinary chat.
export function experience(cwd: string) {
  try {
    return learning(cwd)
  } catch {
    return undefined
  }
}
export function advice(cwd: string) {
  return learningContext(experience(cwd))
}
export function learned(cwd: string, ticket: Ticket) {
  try {
    learn(cwd, ticket)
  } catch {
    /* The landing journal is authoritative. */
  }
}
export function withExperience(cwd: string, state: ProductionState) {
  const tickets = state.tickets.map((t) =>
    t.approval || t.handover ? { ...t, preview: preview(cwd, t) } : t,
  )
  return { ...state, tickets, experience: experience(cwd), suggestedCheck: suggestedCheck(cwd) }
}
export function recordPreference(cwd: string, body: string) {
  const event = memoryRequest(body)
  if (!event) throw Error('Use a single, explicit memory request.')
  remember(cwd, body)
  const found = learning(cwd).preferences.some(
    (p) => p.text === event.text && p.scope === event.scope && p.kind === event.kind,
  )
  if (found !== (event.type === 'remember'))
    throw Error(
      'Memory was not updated. Use one short preference without private details or permissions.',
    )
}
