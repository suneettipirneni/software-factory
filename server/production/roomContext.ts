import { roomListener } from './roomListener.ts'
import { nextObservation } from './roomObservations.ts'
import { teamMembers } from '../../shared/production/staffing.ts'
import { roomAudience, workAudience } from './roomAudience.ts'
import { directTurn } from './directTurn.ts'
import { publicConversation, publicText } from './activity.ts'
import { recordRoomReply, subscribe } from './roomEvents.ts'
import type { RoomDecision } from './roomDecision.ts'
import { earlierContext } from './roomHistory.ts'
import type {
  ChannelAudience,
  ChannelRead,
  Ticket,
  WorkUpdate,
} from '../../shared/production/contracts.ts'
import type { IssuePeople } from './issuePeople.ts'
import { issueExchanges } from '../../shared/production/issueExchanges.ts'
import { isReactionEmoji } from '../../shared/teamUpdate.ts'

type Wake = { row?: WorkUpdate; post?: string; remaining?: string[] }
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
  let currentAudience: ChannelAudience | undefined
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
  // Migrate older saved waits once. Diagnostics rotate independently of
  // outstanding questions, including while a response is being composed.
  const waits = (stats.pendingObservations ??= [])
  for (const row of history) {
    if (
      row.deferred &&
      row.target &&
      row.agent &&
      !waits.some((w) => w.target === row.target && w.member === row.deferred?.member)
    )
      waits.push({ ...row.deferred, target: row.target, agent: row.agent })
    delete row.deferred
  }
  function snapshot() {
    // Store identities only. Resume re-resolves current project posts and
    // membership. A second reader waiting on the same target must not
    // displace the interrupted first reader.
    const pendingAudience: ChannelAudience[] = currentAudience ? [currentAudience] : []
    const pendingReplies: number[] = []
    for (const e of pending.values()) {
      if (e.row?.kind === 'reply' && !audience(e).length) {
        if (rows.includes(e.row)) pendingReplies.push(e.row.seq)
        continue
      }
      if (
        currentAudience &&
        ('seq' in currentAudience
          ? currentAudience.seq === e.row?.seq
          : currentAudience.post === e.post)
      )
        continue
      const members = audience(e).map((m) => m.id)
      if (!members.length) continue
      if (e.post) pendingAudience.push({ post: e.post, members })
      else if (e.row && rows.includes(e.row)) pendingAudience.push({ seq: e.row.seq, members })
    }
    return structuredClone({ ...stats, pendingReplies, pendingAudience })
  }
  function ready() {
    return pending.size > 0 || !!nextObservation(ticket, waits, rows)
  }
  function schedule() {
    if (busy || timer || life.signal.aborted || !ready()) return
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
    if (row.to !== 'You' || recipient({ row })) enqueue(ticket.id + '/' + row.seq, { row })
  })
  // A public answer can itself ask for clarification. Follow the reply
  // chain, not the latest speaker. Don't start another circuit between
  // the same readers unless a real worker has intervened.
  function asksBack(answer: WorkUpdate) {
    if (answer.kind !== 'reply' || !/[?？؟]/u.test(answer.text)) return false
    const bySeq = issueExchanges(rows).messages
    const publicReplies = new Set(
      history.filter((h) => h.outcome === 'reply').map((h) => h.response),
    )
    let cursor = answer.replyTo && bySeq.get(answer.replyTo)
    while (cursor && cursor.kind === 'reply' && publicReplies.has(cursor.seq)) {
      if (cursor.agent === answer.agent && /[?？؟]/u.test(cursor.text)) return false
      cursor = cursor.replyTo && bySeq.get(cursor.replyTo)
    }
    return true
  }
  // Restore an unanswered handoff and the finding it refers to. Never
  // replay a completed decision (including silence) or a settled exchange.
  // A reply written just before a pause may still be waiting for its
  // addressee. Only explicit follow-ups continue a completed exchange.
  // A later status message must not displace a queued or in-flight question.
  // Persist only sequence numbers, never a second copy of the message.
  const restoringQueue = stats.pendingReplies !== undefined
  const queued = new Set([
    ...(stats.pendingReplies ?? []),
    ...history.filter((h) => h.outcome === 'cancelled').flatMap((h) => h.triggers),
  ])
  // Older builds recorded the sender but had no recipient queue. Recover
  // public questions from the current stage only, once, on upgrade.
  if (!restoringQueue) {
    const start = rows.findLast((r) => r.kind === 'started')?.seq ?? 0
    for (const h of history) {
      if (h.outcome === 'reply' && h.response && h.response > start) queued.add(h.response)
    }
  }
  const unfinished = new Map<number, string[]>()
  for (const record of stats.pendingAudience ?? []) {
    if ('seq' in record) unfinished.set(record.seq, record.members)
    else if (known.has(record.post)) {
      const event = { post: record.post, remaining: record.members }
      if (recipient(event)) enqueue('post/' + record.post, event)
    }
  }
  stats.pendingReplies = []
  delete stats.pendingAudience
  const latest = rows.findLast((r) => ['reply', 'finding', 'handoff'].includes(r.kind))
  for (const reply of rows) {
    const remaining = unfinished.get(reply.seq)
    if (remaining) {
      const event = { row: reply, remaining }
      if (recipient(event)) enqueue(ticket.id + '/' + reply.seq, event)
      continue
    }
    if (reply.kind !== 'reply') {
      if (
        queued.has(reply.seq) &&
        !history.some((h) => h.outcome !== 'cancelled' && h.triggers.includes(reply.seq)) &&
        recipient({ row: reply })
      )
        enqueue(ticket.id + '/' + reply.seq, { row: reply })
      continue
    }
    if (waits.some((w) => w.target === reply.seq)) continue
    if (!queued.has(reply.seq) && reply !== latest) continue
    if (
      !history.some(
        (h) =>
          (h.outcome !== 'cancelled' && h.triggers.includes(reply.seq)) ||
          (h.response === reply.seq &&
            !(restoringQueue && queued.has(reply.seq)) &&
            h.target !== undefined &&
            rows.find((r) => r.seq === h.target)?.kind === 'reply'),
      ) &&
      !rows.some(
        (r) =>
          r.replyTo === reply.seq &&
          r.kind === 'reply' &&
          r.agent === rows.find((p) => p.seq === reply.replyTo)?.agent,
      )
    )
      enqueue(ticket.id + '/' + reply.seq, { row: reply })
  }
  const recent = rows.filter((r) => r.kind === 'finding' || r.kind === 'handoff')
  const last = recent.at(-1)
  const decided = new Set(
    history.filter((r) => r.outcome !== 'cancelled').flatMap((r) => r.triggers),
  )
  const interrupted = new Set(
    history.filter((r) => r.outcome === 'cancelled').flatMap((r) => r.triggers),
  )
  if (
    last &&
    !pending.has(ticket.id + '/' + last.seq) &&
    !decided.has(last.seq) &&
    (last.kind === 'handoff' || interrupted.has(last.seq))
  ) {
    const pair = recent.slice(
      last.kind === 'handoff' && recent.at(-2)?.kind === 'finding' ? -2 : -1,
    )
    for (const row of pair) {
      if (row.to === 'You' || decided.has(row.seq) || rows.some((r) => r.replyTo === row.seq))
        continue
      enqueue(ticket.id + '/' + row.seq, { row })
    }
  }
  schedule()
  function human() {
    for (const post of people(true)) {
      if (known.has(post.id)) continue
      known.add(post.id)
      enqueue('post/' + post.id, { post: post.id })
    }
  }
  function audience(event: Wake) {
    const crew = ticket.crew
    if (!crew) return []
    const members = event.row
      ? workAudience(crew, event.row)
      : roomAudience(
          crew,
          undefined,
          undefined,
          people(false).find((p) => p.id === event.post)?.body ?? '',
        )
    const remaining = event.remaining
    return remaining ? members.filter((m) => remaining.includes(m.id)) : members
  }
  function recipient(event: Wake) {
    return audience(event)[0]
  }
  async function drain() {
    if (busy || life.signal.aborted) return
    const revisit = nextObservation(ticket, waits, rows)
    if (!pending.size && !revisit) return
    clearTimeout(timer)
    timer = undefined
    busy = true
    // An addressed reply owns its turn. An unrelated burst must not
    // redirect it to whichever specialist posted most recently.
    // Process fresh mentions first if the same question has multiple readers.
    const retry =
      revisit && !pending.has(ticket.id + '/' + revisit.question.seq) ? revisit : undefined
    const entries: [string, Wake][] = retry
      ? [[ticket.id + '/' + retry.question.seq, { row: retry.question }]]
      : [...pending]
    const directEntry =
      entries.find(([, e]) => !!e.remaining) ??
      entries.find(([, e]) => e.row?.kind === 'reply') ??
      entries.find(([, e]) => !!recipient(e))
    const batch = new Map(directEntry ? [] : entries)
    if (directEntry) {
      const row = directEntry[1].row
      const prior = entries[entries.indexOf(directEntry) - 1]
      if (
        row?.kind === 'handoff' &&
        prior?.[1].row?.kind === 'finding' &&
        prior[1].row.agent === row.agent &&
        !recipient(prior[1])
      ) {
        batch.set(...prior)
      }
      batch.set(...directEntry)
    }
    for (const key of batch.keys()) pending.delete(key)
    const through = rows.at(-1)?.seq ?? 0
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
      if (retry && outcome !== 'cancelled') {
        const index = waits.indexOf(retry.wait)
        if (index >= 0) waits.splice(index, 1)
      }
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
      const [target, event] = changed
      const source = event.row
      const [addressed, ...others] = retry ? [] : audience(event)
      if (event.remaining && !addressed) return finish('stale', 'Recipient unavailable')
      // Keep the remaining readers on the same message. Each gets a fresh
      // snapshot after the preceding reader has replied or stayed quiet.
      if (addressed) {
        const members = [addressed, ...others].map((m) => m.id)
        if (source) currentAudience = { seq: source.seq, members }
        else if (event.post) currentAudience = { post: event.post, members }
      }
      if (others.length) pending.set(target, { ...event, remaining: others.map((m) => m.id) })
      if (source?.kind === 'reply') {
        const read = directTurn(
          ticket,
          source,
          visible,
          trace,
          people,
          retry?.person.id ?? addressed?.id,
          retry?.observation,
        )
        if (!read) return finish('stale', 'Recipient unavailable or already answered')
        stats.considered++
        const choice = await decide(read.context, life.signal, read.member)
        if (life.signal.aborted) return finish('cancelled')
        if (!choice) return finish('failed', 'Unreadable response')
        if (retry) {
          // A tester may correct a result or begin a different attempt
          // while the public reply is being written.
          const latest = nextObservation(ticket, [retry.wait], rows)
          if (!latest) return finish('stale', 'The original observation is no longer current.')
          if (latest.observation !== retry.observation)
            return finish('cancelled', 'A newer finding arrived. Reading again.')
        }
        if (choice.waitForFinding) {
          if (read.canWaitForFinding) {
            waits.push({
              target: source.seq,
              agent: read.member.name,
              member: read.member.id,
              after: through,
            })
            return finish('quiet', 'Waiting for a public finding before answering.')
          }
          return finish('quiet', 'No supporting observation in the channel.')
        }
        if (!choice.target && !choice.message) return finish('quiet')
        if (choice.target !== read.target || !choice.message)
          return finish('failed', 'Invalid reply target or empty message')
        if (read.changed()) {
          if (!retry)
            pending.set(
              target,
              addressed ? { ...event, remaining: [addressed, ...others].map((m) => m.id) } : event,
            )
          return finish('cancelled', 'New context arrived while composing. Reading again.')
        }
        if (!read.deliver(choice.message))
          return finish('stale', 'Conversation changed or already answered')
        const answer = rows.at(-1)!
        trace.response = recordRoomReply(answer)
        if (answer.kind === 'reply') {
          // A new teammate can join mid-thread. Don't bounce the same
          // directed ping between public readers until a worker contributes.
          const pings = audience({ row: answer })
          const remaining = pings
            .filter((m) => {
              let cursor: WorkUpdate | undefined = source
              while (cursor?.kind === 'reply' && history.some((h) => h.response === cursor?.seq)) {
                if (
                  cursor.agent === answer.agent &&
                  audience({ row: cursor }).some((r) => r.id === m.id)
                )
                  return false
                cursor = cursor.replyTo ? visible.get(cursor.replyTo) : undefined
              }
              return true
            })
            .map((m) => m.id)
          if (remaining.length) enqueue(ticket.id + '/' + answer.seq, { row: answer, remaining })
          else if (!pings.length && asksBack(answer))
            enqueue(ticket.id + '/' + answer.seq, { row: answer })
        }
        return finish(isReactionEmoji(choice.message) ? 'reaction' : 'reply')
      }
      // A progress burst may follow a human question before the room drains.
      // Match the latest eligible question first, without a separate model
      // turn or another copy of the operator's text in saved diagnostics.
      const human =
        !addressed && trace.human
          ? people(false)
              .filter((post) => batch.has('post/' + post.id) && publicText(post.body))
              .sort((a, b) => b.created - a.created)[0]
          : undefined
      const listener = addressed
        ? { member: addressed, related: undefined, reason: 'Addressed directly' }
        : roomListener(
            crew,
            human ? undefined : source,
            visible,
            history,
            human && publicText(human.body),
          )
      const member = listener.member
      trace.reason = listener.reason
      if (!member) return finish('stale', 'No other eligible teammate')
      trace.agent = member.name
      const room = publicConversation(
        ticket,
        life.signal,
        source?.stage ?? (ticket.phase === 'researching' ? 'Research' : 'Build'),
        member,
        people,
        addressed ? (source?.seq ?? event.post) : human?.id,
      )
      if (!room) return finish('stale', 'Session changed')
      const messages = room.initial.messages
      const targets = messages.flatMap((m) =>
        m.target && batch.has(m.target) && (!human || batch.get(m.target)?.post) ? [m.target] : [],
      )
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
      const related = listener.related
      if (related && !room.included.has(related.seq) && !earlier.includes(related)) {
        earlier.push(related)
        earlier.sort((a, b) => a.seq - b.seq)
      }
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
        independentReview: ticket.turn?.kind === 'review',
        issue: publicText(ticket.title),
        available: teamMembers(crew)
          .filter((m) => m.id !== member.id)
          .map((m) => m.name),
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
      if (room.answer(choice.target, choice.message)) {
        trace.response = recordRoomReply(rows.at(-1)!)
        finish(isReactionEmoji(choice.message) ? 'reaction' : 'reply')
      } else finish('stale', 'Original changed or already answered')
    } catch {
      finish(
        life.signal.aborted ? 'cancelled' : 'failed',
        life.signal.aborted ? undefined : 'Reader unavailable',
      )
    } finally {
      currentAudience = undefined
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
