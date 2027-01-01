import type { GoalSource } from '../../shared/goalSource.ts'
import {
  verification,
  teamExcerpts,
  type Skills,
  type Origin,
  type Ticket,
} from '../../shared/production/contracts.ts'
import {
  activeClaim,
  sameTarget,
  sameRoster,
  originStatus,
  type AcceptanceTarget,
} from '../../shared/production/intake.ts'
import { sessionCode } from '../../shared/sessionCode.ts'

export type DeliveryMode = 'pipeline' | 'compare' | 'returned'

export function switchDelivery(current: DeliveryMode, next: 'pipeline' | 'compare'): DeliveryMode {
  if (next === 'compare') return 'compare'
  // After the first visit keep the comparison fields mounted when returning
  // to the pipeline so verification settings and interview answers survive.
  return current === 'pipeline' ? 'pipeline' : 'returned'
}

export type DeliveryPanel = { mode: DeliveryMode; optionsOpen: boolean }

export function deliveryPanel(
  state: DeliveryPanel,
  event: 'toggle' | 'choosePipeline' | 'compare' | 'return',
): DeliveryPanel {
  if (state.mode === 'compare')
    return event === 'return'
      ? { mode: switchDelivery(state.mode, 'pipeline'), optionsOpen: true }
      : state
  switch (event) {
    case 'toggle':
      return { ...state, optionsOpen: !state.optionsOpen }
    case 'choosePipeline':
      return { ...state, optionsOpen: true }
    case 'compare':
      return state.optionsOpen
        ? { mode: switchDelivery(state.mode, 'compare'), optionsOpen: false }
        : state
    default:
      return state
  }
}

export function comparisonReadiness(
  skills: Skills,
  goal: string,
  principle: string,
  verify: string,
  models: string[],
) {
  const context =
    goal.trim().length >= 6 &&
    goal.trim().length <= 500 &&
    skills['project-goals'].includes(goal.trim()) &&
    principle.trim().length >= 6 &&
    principle.trim().length <= 500 &&
    skills['design-principles'].includes(principle.trim())
  const valid = verification.safeParse(verify).success
  const assigned =
    models.length === 4 && new Set(models.filter(Boolean).map((id) => id.toLowerCase())).size === 4
  return { context, valid, assigned }
}

// Decide once on opening. Reading project settings later must not switch
// delivery methods while someone is typing or granting edit access.
export function initialDelivery(options: {
  ready: boolean
  audit: boolean
  seeded: boolean
}): DeliveryMode {
  return options.audit || (options.ready && !options.seeded) ? 'compare' : 'pipeline'
}

export function comparisonSource(source?: GoalSource, session?: number) {
  if (source) return 'Team ' + source.selected
  if (session !== undefined) return 'Session ' + sessionCode(session)
}

export function comparisonClaim(instructions: string, checks: string, source?: GoalSource) {
  const parts = [instructions.trim()]
  if (checks.trim()) parts.push('Success criteria\n' + checks.trim())
  return parts.join('\n\n') + (source ? teamExcerpts(source) : '')
}

// Intake can attach another source to an open ticket instead of creating one.
export function comparisonReceipt(
  tickets: (Pick<Ticket, 'id' | 'sources' | 'claim' | 'phase' | 'models' | 'origins'> &
    AcceptanceTarget)[],
  claim: string,
  target: AcceptanceTarget & { source: string; models: string[]; origin?: Origin },
) {
  const ticket = activeClaim(tickets, claim)
  if (
    ticket &&
    sameTarget(ticket, target) &&
    sameRoster(ticket, target) &&
    ticket.sources.includes(target.source.trim()) &&
    (!target.origin || originStatus(ticket, target.origin) === 'linked')
  )
    return ticket.id
}

// Only operator-authored text can supply initial instructions. Agent replies
// remain quoted evidence until the operator chooses to copy an excerpt.
export function teamComparisonBrief(source: GoalSource) {
  const selected = source.messages.find((m) => m.id === source.selected && m.author === 'You')
  const report = selected?.body.trim().replace(/^(?:@[\w-]+[ ,]+)+/, '')
  if (!report || report.length > 800) return
  const title = report
    .split(/[.?!]\s|\n/)[0]
    .slice(0, 120)
    .trim()
  if (!title) return
  return {
    title,
    instructions: report,
    checks:
      'Add a regression test that reproduces the issue and passes with the fix. Keep existing tests passing.',
  }
}

export function projectCheck(skills: Skills) {
  const checks = new Set(
    skills['empirical-research']
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => verification.safeParse(line).success),
  )
  return checks.size === 1 ? [...checks][0] : undefined
}

export function firstExcerpt(text: string) {
  return (text.split('\n').find((line) => line.trim().length >= 6) ?? text)
    .trim()
    .slice(0, 500)
    .trim()
}

export function comparisonModels(rows: { id: string; efforts: string[] }[]) {
  const known = new Set<string>()
  return rows
    .filter((row) => {
      const key = row.id.toLowerCase()
      if (known.has(key) || (row.efforts.length && !row.efforts.includes('medium'))) return false
      known.add(key)
      return true
    })
    .map((row) => row.id)
}
