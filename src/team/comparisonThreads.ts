import { issueChannels, type BoardRooms } from './issueChannels.ts'
import { leadQuestion } from '../../shared/production/contracts.ts'
import { sharedPatch } from '../../shared/production/candidates.ts'
import type { ProductionState, Ticket } from '../../shared/production/contracts.ts'
import type { TeamPost } from '../../shared/contracts.ts'
import { sourcePosts } from '../goals/origins.ts'
import { ticketLabel, pauseDetail } from '../production/desk.ts'
import { managerReview, type ReviewItem } from '../production/reviews.ts'

export type ComparisonLink = {
  ticket: Ticket
  post: TeamPost
  label: string
  detail: string
  decision?: ReviewItem
  managerReview?: ReturnType<typeof managerReview>
}

export type ComparisonRequest = {
  kind: 'comparison'
  decision: ReviewItem
  id: string
  title: string
  label: string
  detail: string
  failed: boolean
  question: boolean
  post: TeamPost
}

function detail(ticket: Ticket) {
  if (ticket.error) return ticket.error
  if (ticket.phase === 'paused') return pauseDetail(ticket.pauseReason)
  if (ticket.progress) {
    if (!ticket.conversational) return ticket.progress
    const { crew, turn } = ticket
    if (crew && turn && (turn.kind === 'building' || turn.kind === 'review')) {
      const people = turn.participants ?? (turn.kind === 'review' ? crew.reviewers : crew.builders)
      const names = people.filter((p) => turn.agents.includes(p.id)).map((p) => p.name)
      if (!names.length)
        return turn.kind === 'review'
          ? 'Independent review in progress'
          : 'Engineering work in progress'
      if (turn.correction) {
        const action = turn.kind === 'review' ? 'checking correction ' : 'working on correction '
        return (
          names.join(' and ') + (names.length === 1 ? ' is ' : ' are ') + action + turn.correction
        )
      }
      const activity =
        turn.kind === 'review'
          ? 'checking both versions independently'
          : ticket.phase === 'researching'
            ? names.length === 1
              ? 'testing an approach'
              : 'testing two approaches'
            : 'building the change'
      return names.join(' and ') + (names.length === 1 ? ' is ' : ' are ') + activity
    }
    const step = ticket.progress.split(' · ')[1]
    if (step && /^(?:Builder|Blind reviewer) /.test(step)) {
      const reviewing = step.startsWith('Blind')
      const people = reviewing ? crew?.reviewers : crew?.builders
      const names = step
        .split(' + ')
        .map((label) => people?.[Number(label.slice(-1)) - 1]?.name ?? label)
      return (
        names.join(' and ') +
        (names.length === 1 ? ' is ' : ' are ') +
        (reviewing
          ? 'checking both versions independently'
          : ticket.phase === 'researching'
            ? 'testing two approaches'
            : 'building the change')
      )
    }
    const round = ticket.progress.match(/^Round (\d+) · (Building candidate|Blind review) (\d+)$/)
    if (round) {
      const stage = ticket.phase === 'researching' ? 'prototypes' : 'builds'
      const status =
        round[2] === 'Blind review'
          ? 'Reviewer ' + round[3] + ' is checking both ' + stage
          : 'Builder ' +
            round[3] +
            ' is working on the ' +
            (stage === 'builds' ? 'final change' : 'prototype')
      return round[1] === '1' ? status : status + ' after a failed check'
    }
    if (ticket.progress.startsWith('Checking the claim'))
      return (ticket.crew?.lead?.name ?? 'Lead') + ' is checking the starting point'
    if (ticket.progress.startsWith('Checking available')) return 'Assigning builders and reviewers'
    return ticket.progress
  }
  const result = ticket.result ?? ticket.research
  if (!result) return ticket.verify
  const checks = result.evidence.filter((e) => e.round === result.rounds)
  const passing = checks.filter((e) => e.exitCode === 0 && !e.regression).length
  if (ticket.approval || ticket.handover)
    return 'Two independent reviews · View changes and test results'
  const outcome =
    result.verdict === 'tie'
      ? sharedPatch(result)
        ? 'Identical patches'
        : 'Both candidates passed'
      : result.winner !== null
        ? (ticket.result ? 'Build ' : 'Prototype ') +
          (result.winner === 0 ? 'A' : 'B') +
          ' selected'
        : 'No passing candidate'
  return checks.length
    ? outcome + ' · ' + passing + '/' + checks.length + ' suite runs passed'
    : outcome
}

// Project the source links onto existing chat rows. Never append a synthetic
// reply or allow review evidence to become input to the next discussion.
export function comparisonThreads(
  posts: TeamPost[],
  project: string | undefined,
  data: ProductionState | undefined,
  decisions: ReviewItem[],
  board?: BoardRooms,
) {
  const byMessage = new Map<TeamPost, ComparisonLink[]>()
  const timeline = new Map<TeamPost, ComparisonLink[]>()
  const byRoot = new Map<TeamPost, ComparisonLink[]>()
  const requests: ComparisonRequest[] = []
  const rooms = issueChannels(project, posts, data?.tickets ?? [], board)
  const roomByTicket = new Map([...rooms.values()].map((room) => [room.ticket.id, room]))
  const handoffs = new Map<TeamPost, string>()
  const roots = new Map(posts.filter((p) => p.repo === project && !p.parent).map((p) => [p.id, p]))
  const reviews = new Map(decisions.filter((d) => d.kind === 'ticket').map((d) => [d.id, d]))
  const landing = decisions.find((d) => d.kind === 'landing')
  const pending = new Set(
    data?.landing.active?.candidateIds ?? data?.landing.queue.map((c) => c.id),
  )
  const superseded = new Set(data?.tickets.map((t) => t.previous))
  const shown = new Set<ReviewItem>()
  function add(index: Map<TeamPost, ComparisonLink[]>, post: TeamPost, link: ComparisonLink) {
    const rows = index.get(post) ?? []
    if (!rows.some((r) => r.ticket.id === link.ticket.id)) rows.push(link)
    index.set(post, rows)
  }
  for (const ticket of data?.tickets ?? []) {
    if (superseded.has(ticket.id)) continue
    const stalled = managerReview(ticket)
    const decision = stalled
      ? undefined
      : (reviews.get(ticket.id) ??
        (ticket.phase === 'queued' && pending.has(ticket.id) ? landing : undefined))
    const sources = sourcePosts(ticket, posts, project)
    const room = roomByTicket.get(ticket.id)
    if (room) {
      for (const source of sources)
        if (source.channel !== room.anchor.channel) handoffs.set(source, room.anchor.channel)
    }
    for (const post of room ? [room.anchor] : sources) {
      const root = room ? room.anchor : roots.get(post.parent ?? post.id)
      if (!root) continue
      const waiting =
        ticket.phase === 'queued' &&
        !ticket.approval &&
        data?.tickets.some((t) => t.approval && t.id === data.landing.queue[0]?.id)
      const link = {
        ticket,
        post,
        label: waiting
          ? 'Waiting for the earlier change'
          : stalled
            ? 'Review paused'
            : (decision?.action ?? ticketLabel(ticket)),
        detail: waiting
          ? 'The team will recheck this work after the earlier change is approved.'
          : stalled
            ? stalled.lead +
              ' owns verification. ' +
              (stalled.saved === 1 ? 'One draft saved.' : 'Both drafts saved.')
            : detail(ticket),
        managerReview: stalled,
        decision,
      }
      add(byMessage, post, link)
      add(byRoot, root, link)
      add(timeline, ticket.conversational ? post : root, link)
      if (decision && !shown.has(decision)) {
        shown.add(decision)
        requests.push({
          kind: 'comparison',
          decision,
          id: decision.id,
          post,
          title: decision.kind === 'landing' ? decision.title : ticket.title,
          label: link.label,
          detail: decision.kind === 'landing' ? decision.detail : link.detail,
          failed: decision.failed,
          question: !!leadQuestion(ticket),
        })
      }
    }
  }
  return { byMessage, byRoot, timeline, requests, rooms, roomByTicket, handoffs }
}
