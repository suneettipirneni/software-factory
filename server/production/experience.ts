import { preview } from './preview.ts'
import { learningContext } from '../../shared/production/learning.ts'
import { suggestedCheck, learning, learn } from './learning.ts'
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
export function advice(cwd: string, task = '') {
  return learningContext(experience(cwd), task)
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
