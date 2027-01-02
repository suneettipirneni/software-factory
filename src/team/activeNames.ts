import type { Ticket } from '../../shared/production/contracts.ts'
import { teamMembers } from '../../shared/production/staffing.ts'

// A staffing change can happen while the previous team finishes a turn.
export function activeNames({ phase, turn, crew }: Pick<Ticket, 'phase' | 'turn' | 'crew'>) {
  if (!turn || (phase !== 'building' && phase !== 'researching')) return ''
  const people = turn.participants ?? teamMembers(crew)
  return [...new Set(turn.agents)]
    .map((id) => people.find((person) => person.id === id)?.name)
    .filter(Boolean)
    .join(' & ')
}
