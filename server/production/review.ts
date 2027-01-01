import { cases } from '../codex/testCases.ts'
import type { ProductionState, Review } from '../../shared/production/contracts.ts'
import type { CandidateEvidence } from '../../shared/production/candidates.ts'
import { medianMs, type TimeBudget } from '../../shared/production/measurements.ts'

export const week = 7 * 24 * 60 * 60 * 1000

// Keep only failures attributable to a particular ticket. A reviewer vote or
// an infrastructure failure is not evidence that a defect recurred.
export function failureNames(
  checks: (Pick<CandidateEvidence, 'exitCode' | 'output'> & { command?: string })[],
  budget?: TimeBudget,
) {
  const names = new Set<string>()
  for (const check of checks) {
    if (check.exitCode !== 0) {
      for (const name of cases(check.output, true, check.command)) names.add(name)
    } else if (budget) {
      const median = medianMs(check.output, budget.name)
      if (median !== undefined && median > budget.maxMs) names.add('Time budget · ' + budget.name)
    }
  }
  return [...names]
}

export function weeklyReview(state: ProductionState, at: number): Review {
  const from = at - week
  const tickets = new Map(state.tickets.map((ticket) => [ticket.id, ticket]))
  const touched = new Set<string>()
  const outcomes = { landed: 0, returned: 0, adopted: 0, discarded: 0 }
  const groups = new Map<string, { name: string; verify: string; ids: Set<string> }>()
  for (const event of state.history) {
    if (event.at <= from || event.at > at || !event.id) continue
    if (event.outcome) outcomes[event.outcome]++
    const ticket = tickets.get(event.id)
    if (!ticket) continue
    touched.add(ticket.id)
    for (const name of event.failures ?? []) {
      const { verify } = ticket
      const key = JSON.stringify([verify, name])
      const group = groups.get(key) ?? { name, verify, ids: new Set<string>() }
      group.ids.add(ticket.id)
      groups.set(key, group)
    }
  }
  const recurring = [...groups.values()]
    .filter((group) => group.ids.size > 1)
    .map(({ name, verify, ids }) => ({ name, verify, ticketIds: [...ids], count: ids.size }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  return { from, at, tickets: touched.size, ...outcomes, recurring }
}

export function recordReview(state: ProductionState, at = Date.now()) {
  state.review = weeklyReview(state, at)
  state.auditDue = at + week
  state.history.unshift({ at, message: 'Reviewed the last seven days of project activity.' })
}
