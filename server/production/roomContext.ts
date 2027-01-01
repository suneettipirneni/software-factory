import { workConversation, publicText } from './activity.ts'
import { subscribe } from './roomEvents.ts'
import type { RoomDecision } from './roomDecision.ts'
import { earlierContext } from './roomHistory.ts'
import type { ChannelRead, Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
import type { IssuePeople } from './issuePeople.ts'
import { issueExchanges } from '../../shared/production/issueExchanges.ts'
import { isReactionEmoji } from '../../shared/teamUpdate.ts'

type Wake = { row?: WorkUpdate; post?: string }
export function roomContext(
  ticket: Ticket,
  signal: AbortSignal,
  people: IssuePeople,
  decide: RoomDecision,
) {
  const rows = (ticket.worklog ??= [])
  const pending = new Map<string, Wake>()
  const known = new Set(people(true).map((post) => post.id))
  const life = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let busy = false
  const stats = (ticket.channelActivity ??= {
    received: 0,
    considered: 0,
    quiet: 0,
    sent: 0,
    stale: 0,
    failed: 0,
  })
  const history = (stats.history ??= [])
  for (const row of history) if (row.outcome === 'reading') row.outcome = 'cancelled'
  function snapshot() {
    return structuredClone(stats)
  }
  function schedule() {
    if (busy || timer || life.signal.aborted || !pending.size) return
    timer = setTimeout(() => {
      timer = undefined
      void drain()
    }, 1800)
    timer.unref()
  }
  function enqueue(target: string, event: Wake) {
    stats.received++
    pending.set(target, event)
    schedule()
  }
  const unsubscribe = subscribe(rows, (row) => {
    if (row.to !== 'You') enqueue(ticket.id + '/' + row.seq, { row })
  })
  // Restore an unanswered handoff and the finding it refers to. Never
  // replay a completed decision (including silence) or a settled exchange.
  const recent = rows.filter((r) => r.kind === 'finding' || r.kind === 'handoff')
  const last = recent.at(-1)
  const decided = new Set(
    history.filter((r) => r.outcome !== 'cancelled').flatMap((r) => r.triggers),
  )
  const interrupted = new Set(
    history.filter((r) => r.outcome === 'cancelled').flatMap((r) => r.triggers),
  )
  if (last && !decided.has(last.seq) && (last.kind === 'handoff' || interrupted.has(last.seq))) {
    const pair = recent.slice(
      last.kind === 'handoff' && recent.at(-2)?.kind === 'finding' ? -2 : -1,
    )
    for (const row of pair) {
      if (row.to === 'You' || decided.has(row.seq) || rows.some((r) => r.replyTo === row.seq))
        continue
      enqueue(ticket.id + '/' + row.seq, { row })
    }
  }
  function human() {
    for (const post of people(true)) {
      if (known.has(post.id)) continue
      known.add(post.id)
      enqueue('post/' + post.id, { post: post.id })
    }
  }
  async function drain() {
    if (busy || !pending.size || life.signal.aborted) return
    clearTimeout(timer)
    timer = undefined
    busy = true
    const batch = new Map(pending)
    pending.clear()
    const trace: ChannelRead = {
      at: Date.now(),
      triggers: [...batch.values()].flatMap((e) => (e.row ? [e.row.seq] : [])),
      human: [...batch.values()].filter((e) => e.post).length,
      context: [],
      earlier: [],
      outcome: 'reading',
    }
    history.push(trace)
    if (history.length > 40) history.shift()
    function finish(outcome: ChannelRead['outcome'], reason?: string) {
      if (trace.outcome !== 'reading') return
      trace.duration = Math.max(0, Date.now() - trace.at)
      trace.outcome = outcome
      if (reason) trace.reason = reason
      if (outcome === 'reply' || outcome === 'reaction') stats.sent++
      else if (outcome === 'stale' || outcome === 'failed' || outcome === 'quiet') stats[outcome]++
    }
    try {
      const crew = ticket.crew
      if (!crew) return finish('stale', 'Team unavailable')
      const visible = issueExchanges(rows).messages
      const changed = [...batch]
        .reverse()
        .find(([, e]) => e.post || (e.row && visible.get(e.row.seq) === e.row))
      if (!changed) return finish('stale', 'Original message unavailable')
      const [, event] = changed
      const source = event.row
      const qa = crew.reviewers.some((m) => m.id === source?.agent)
      // Follow direct handoffs and ongoing conversations first. Keep review
      // ballots private, even if a reviewer is mentioned by name.
      const seats = [...crew.builders, crew.lead, crew.quality, crew.delivery].filter(
        (m) => !!m && m.id !== source?.agent,
      )
      const text = source?.text ?? people(true).find((p) => p.id === event.post)?.body ?? ''
      const direct = seats.filter(
        (m) =>
          m &&
          (m.name === source?.to ||
            text
              .toLowerCase()
              .split(/[\s,.:!?]+/u)
              .includes('@' + m.name.toLowerCase())),
      )
      const addressed = direct.length === 1 ? direct[0] : undefined
      const participant = rows.findLast(
        (r) => r.kind === 'finding' && seats.some((m) => m?.id === r.agent),
      )
      const member =
        addressed ??
        seats.find((m) => m?.id === participant?.agent) ??
        [qa ? crew.quality : crew.lead, crew.delivery, ...seats].find(
          (m) => m && m.id !== source?.agent,
        )
      if (!member) return finish('stale', 'No other eligible teammate')
      trace.agent = member.name
      const room = workConversation(
        ticket,
        life.signal,
        source?.stage ?? (ticket.phase === 'researching' ? 'Research' : 'Build'),
        member,
        false,
        undefined,
        (fresh) => people(fresh).slice(-8),
      )
      if (!room?.chat) return finish('stale', 'Session changed')
      try {
        const messages = room.initial.messages
        const targets = messages.flatMap((m) => (m.target && batch.has(m.target) ? [m.target] : []))
        trace.context = [...room.included]
        if (!targets.length) return finish('stale', 'No current reply target')
        const earlier = earlierContext(
          [...visible.values()],
          room.included,
          messages
            .filter((m) => m.target && targets.includes(m.target))
            .map((m) => m.message)
            .join(' '),
          member.name,
        )
        trace.earlier = earlier.map((r) => r.seq)
        const previous = rows
          .filter(
            (r) =>
              r.agent === member.id &&
              r.kind === 'finding' &&
              !room.included.has(r.seq) &&
              !trace.earlier.includes(r.seq),
          )
          .slice(-2)
        trace.earlier.push(...previous.map((r) => r.seq))
        const context = JSON.stringify({
          issue: publicText(ticket.title),
          teammate: {
            name: member.name,
            role: member.jobTitle ?? member.role,
            expertise: member.expertise,
          },
          previous: previous.map((r) => r.text),
          earlier: earlier.map((r) => ({ from: r.name, message: r.text, to: r.to })),
          messages,
          newTargets: targets,
        })
        stats.considered++
        const choice = await decide(context, life.signal, member)
        if (life.signal.aborted) return finish('cancelled')
        if (!choice) return finish('failed', 'Unreadable response')
        if (!choice.target && !choice.message) return finish('quiet')
        if (!targets.includes(choice.target) || !choice.message)
          return finish('failed', 'Invalid reply target or empty message')
        trace.target = batch.get(choice.target)?.row?.seq
        if (
          ticket.crew !== crew ||
          (!isReactionEmoji(choice.message) &&
            (!publicText(choice.message) || rows.some((r) => r.text === choice.message))) ||
          rows.some(
            (r) =>
              r.agent === member.id &&
              r.replyTo === batch.get(choice.target)?.row?.seq &&
              r.replyTo !== undefined,
          )
        ) {
          return finish('stale', 'Team changed, duplicate or unsafe response')
        }
        const receipt = room.chat('response', { to: choice.target, message: choice.message })
        if ('sent' in receipt && receipt.sent) {
          trace.response = rows.at(-1)?.seq
          finish(isReactionEmoji(choice.message) ? 'reaction' : 'reply')
        } else finish('stale', 'Original changed or already answered')
      } finally {
        room.close()
      }
    } catch {
      finish(
        life.signal.aborted ? 'cancelled' : 'failed',
        life.signal.aborted ? undefined : 'Reader unavailable',
      )
    } finally {
      busy = false
      schedule()
    }
  }
  function close() {
    signal.removeEventListener('abort', close)
    unsubscribe()
    clearTimeout(timer)
    pending.clear()
    life.abort()
    for (const row of history) if (row.outcome === 'reading') row.outcome = 'cancelled'
  }
  signal.addEventListener('abort', close, { once: true })
  if (signal.aborted) close()
  return { human, close, drain, stats, snapshot }
}
