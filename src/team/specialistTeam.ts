import { parseQuestion } from '../../shared/production/questions.ts'
import type { Ticket } from '../../shared/production/contracts.ts'
import type { ComparisonLink } from './comparisonThreads.ts'
import type { RecordItem, TeamPost } from '../../shared/contracts.ts'
import {
  staffProject,
  matchesExpertise,
  staffingTerms,
  teamMembers,
  type Staffing,
} from '../../shared/production/staffing.ts'
import type { Skill } from '../../shared/production/training.ts'
import { availableSpecialties } from '../workspace/specialistProfiles.ts'
import { colleague } from '../workspace/agentProfiles.ts'

// After a status exchange the last message may no longer be the goal.
// Prefer one active assignment. A paused goal is eligible only on its own.
export function channelAssignment(
  roots: ReadonlyMap<TeamPost, ComparisonLink[]>,
  channel: string,
  thread?: TeamPost,
) {
  let active: Ticket | undefined
  const paused = new Map<string, Ticket>()
  for (const [root, links] of roots) {
    if (root.channel !== channel || (thread && root !== thread)) continue
    for (const { ticket } of links) {
      if (
        ticket.conversational &&
        (ticket.phase === 'failed' || ticket.phase === 'paused') &&
        ticket.crew &&
        !ticket.pendingBrowser
      )
        paused.set(ticket.id, ticket)
      if (!ticket.conversational || (ticket.phase !== 'researching' && ticket.phase !== 'building'))
        continue
      if (active && active.id !== ticket.id) return
      active = ticket
    }
  }
  return active ?? (paused.size === 1 ? [...paused.values()][0] : undefined)
}

// Alternatives proposed by the lead are not project requirements. Keep
// the topic of a yes/no question when the answer relies on it.
function staffingAnswer(question: string, answer: string) {
  const topic = parseQuestion(question)?.question ?? question
  if (
    question === 'Requested changes' ||
    /\bor\b/i.test(topic) ||
    /^(?:no|nope|not now|skip it)\b/i.test(answer.trim())
  )
    return answer
  return topic + '\n' + answer
}

// Match the accepted brief, including quoted Team context. Never import
// unrelated channel chatter or unapproved changes to an issue description.
export function staffingContext(ticket: Ticket, request: string) {
  return [
    ticket.title,
    ticket.claim,
    ticket.boardSnapshot?.title,
    ticket.boardSnapshot?.description,
    ticket.goal,
    ticket.principle,
    ...(ticket.clarifications ?? []).map(({ question, answer }) =>
      staffingAnswer(question, answer),
    ),
    request,
  ]
    .filter(Boolean)
    .join('\n')
}

// A deliberate team update belongs to this goal. Ordinary steering must
// not undo it by applying the defaults for a future project assignment.
export function goalStaffing(ticket: Ticket, staffing?: Staffing): Staffing | undefined {
  if (!ticket.teamUpdate || !ticket.crew) return staffing
  return { included: teamMembers(ticket.crew).map((p) => p.id), excluded: staffing?.excluded ?? [] }
}

export function specialistTeam(
  rows: RecordItem[],
  project: string,
  brief: string,
  stack: string[],
  staffing?: Staffing,
  skills?: Skill[],
  owner?: string,
  ticket?: Ticket,
  assign: (person: RecordItem) => RecordItem = (person) => person,
) {
  const available = rows.filter((a) => a.kind === 'Agents' && (!a.repo || a.repo === project))
  // Rank templates alongside existing staff. Only fill relevant delivery
  // seats, never install the whole catalog or recreate excluded profiles.
  const keywords = staffingTerms(brief)
  // A stalled verification needs someone responsible for acceptance, not
  // another implementation seat. Keep the existing lead and independent QA.
  const needsQualityOwner =
    ticket?.phase === 'failed' &&
    !ticket.crew?.quality &&
    !!ticket.drafts?.copies.some(Boolean) &&
    /\b(?:verification|verify|verified|unverified|review|browser|chromium|playwright|accessibility|regression|qa)\b/i.test(
      ticket.error ?? '',
    )
  const templates = availableSpecialties(rows, project, staffing?.excluded).filter((t) =>
    t.role === 'Lead'
      ? t.id === 'lead-quality' && needsQualityOwner
      : t.expertise.some((label) => matchesExpertise(label, keywords)),
  )
  const candidates = templates.map((t) => ({
    ...t,
    kind: 'Agents' as const,
    name: t.jobTitle,
    id: crypto.randomUUID(),
  }))
  // An explicit request for a better fit reopens technical seats only.
  // Keep the manager layer and prefer incumbents on equally good matches.
  const current = teamMembers(ticket?.crew)
  const incumbents = new Set(current.map((p) => p.id))
  const preferred = new Set(staffing?.included)
  function preference(person: RecordItem) {
    return incumbents.has(person.id) ? 2 : preferred.has(person.id) ? 1 : 0
  }
  if (ticket?.crew) available.sort((a, b) => preference(b) - preference(a))
  const selected = staffProject(
    [...available, ...candidates.map(assign)],
    brief,
    stack,
    ticket?.crew
      ? {
          included: current.filter((p) => p.role === 'Lead').map((p) => p.id),
          excluded: staffing?.excluded ?? [],
        }
      : staffing,
    skills,
    owner,
  )
  const hires: RecordItem[] = []
  for (const member of teamMembers(selected)) {
    const candidate = candidates.find((c) => c.id === member.id)
    if (!candidate || !member.expertise.length) continue
    const person = colleague([...rows, ...hires], { ...candidate, repo: project })
    hires.push(person)
    member.id = person.id
    member.name = person.name
  }
  return { crew: selected, hires }
}

export function staffingPreview(ticket: Ticket, proposal: ReturnType<typeof specialistTeam>) {
  const assigned = new Set(teamMembers(ticket.crew).map((person) => person.id))
  const hired = new Set(proposal.hires.map((person) => person.id))
  const additions = teamMembers(proposal.crew).filter((person) => !assigned.has(person.id))
  const list = new Intl.ListFormat('en')

  const names = additions.filter((person) => !hired.has(person.id)).map((person) => person.name)
  const roles = proposal.hires.map((person) => {
    const role = (person.jobTitle ?? person.role ?? 'specialist').toLowerCase()
    return (/^[aeiou]/.test(role) ? 'an ' : 'a ') + role
  })
  const changes = []
  if (names.length) changes.push('bring in ' + list.format(names))
  if (roles.length) changes.push('hire ' + list.format(roles))
  const summary = changes.join(' and ') || 'update assignments'
  const action = summary[0].toUpperCase() + summary.slice(1)
  if (ticket.phase === 'paused')
    return action + '. The goal stays paused. Resume before revising the brief.'
  if (ticket.phase === 'failed') return action + '. Work won’t restart until you retry.'
  return action + '. The new team takes over at the next handoff.'
}
