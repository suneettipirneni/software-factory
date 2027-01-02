import type { Ticket } from '../../shared/production/contracts.ts'
import type { ComparisonLink } from './comparisonThreads.ts'
import type { RecordItem, TeamPost } from '../../shared/contracts.ts'
import {
  staffProject,
  staffingTerms,
  teamMembers,
  type Staffing,
} from '../../shared/production/staffing.ts'
import type { Skill } from '../../shared/production/training.ts'
import { specialistProfiles } from '../workspace/specialistProfiles.ts'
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
      if (ticket.conversational && ticket.phase === 'failed' && !ticket.pendingBrowser)
        paused.set(ticket.id, ticket)
      if (!ticket.conversational || (ticket.phase !== 'researching' && ticket.phase !== 'building'))
        continue
      if (active && active.id !== ticket.id) return
      active = ticket
    }
  }
  return active ?? (paused.size === 1 ? [...paused.values()][0] : undefined)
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
    ...(ticket.clarifications ?? []).flatMap(({ question, answer }) => [question, answer]),
    request,
  ]
    .filter(Boolean)
    .join('\n')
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
  const templates = specialistProfiles.filter(
    (t) =>
      !staffing?.excluded.includes(t.id) &&
      (t.role === 'Lead'
        ? t.id === 'lead-quality' && needsQualityOwner
        : t.expertise.some((e) =>
            e
              .toLowerCase()
              .split(' ')
              .some((k) => keywords.has(k)),
          )) &&
      !rows.some((a) => a.id === t.id && (a.repo || a.jobTitle)) &&
      !available.some((a) => a.jobTitle === t.jobTitle),
  )
  const candidates = templates.map((t) => ({
    ...t,
    kind: 'Agents' as const,
    name: t.jobTitle,
    id: crypto.randomUUID(),
  }))
  const selected = staffProject(
    [...available, ...candidates.map(assign)],
    brief,
    stack,
    staffing,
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
