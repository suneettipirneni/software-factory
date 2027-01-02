import { isRoomReply } from './roomEvents.ts'
import { workAudience } from './roomAudience.ts'
import { issueExchanges } from '../../shared/production/issueExchanges.ts'
import type { WorkUpdate } from '../../shared/production/contracts.ts'

export type IssueNotice = false | 'general' | 'direct' | 'human'

// Worklog sequences are monotone within a ticket. Each worker owns its
// cursor, so reading never marks another worker's messages as seen.
export function issueReader(
  rows: WorkUpdate[],
  scope: string,
  member: string,
  active: () => boolean,
  blind: boolean,
  lead?: string,
  mailbox?: ReturnType<typeof import('./issuePeople.ts').operatorMailbox>,
  focus?: number,
  crew?: import('../../shared/production/staffing.ts').Crew,
  onRead?: (ids: Set<number>) => void,
  image?: (row: WorkUpdate) => string | undefined,
) {
  const offered = new Map<string, WorkUpdate>()
  let through = 0
  let before = 0
  const empty = { messages: [], more: false }
  const included = new Set<number>()
  let missedRequest: number | undefined
  const deliveredAhead = new Set<number>()
  function addressed(row: WorkUpdate, parents: Map<WorkUpdate, WorkUpdate>) {
    return (
      row.agent !== member &&
      (row.kind === 'finding' || row.kind === 'handoff' || row.kind === 'reply') &&
      (parents.get(row)?.agent === member ||
        (crew && workAudience(crew, row).some((person) => person.id === member)))
    )
  }
  function page(direction: 'initial' | 'new' | 'earlier') {
    const earlier = direction === 'earlier'
    if (!active() || (earlier && (blind || !before))) return empty
    const human = earlier || blind ? [] : (mailbox?.read() ?? [])
    if (!human.length && !earlier && (rows.at(-1)?.seq ?? 0) <= through) return empty
    const { messages: visible, parents } = issueExchanges(rows)
    const updates: WorkUpdate[] = []
    for (const row of rows) {
      if (!visible.has(row.seq) && !parents.has(row)) continue
      if (blind && (row.replyTo !== undefined || row.agent !== lead || !row.baselineNote)) continue
      // A separate public reader can speak for this teammate mid-turn.
      // Include that context without echoing messages sent by the worker.
      if (
        direction === 'initial' ||
        (earlier
          ? row.seq < before
          : row.seq > through &&
            !deliveredAhead.has(row.seq) &&
            (row.agent !== member || isRoomReply(row)))
      )
        updates.push(row)
    }
    // Start with recent context, then drain bursts in order. A late reply
    // brings along its parent even if it was outside the initial window.
    const batch = direction === 'new' ? updates.slice(0, 8) : updates.slice(-8)
    const more = direction === 'new' && updates.length > batch.length
    if (direction === 'initial' && focus !== undefined && !blind) {
      const target = updates.find((r) => r.seq === focus)
      if (target && !batch.includes(target)) batch.unshift(target)
    }
    if (!earlier) {
      // A direct notification should deliver its question on the next read.
      // Reserve one slot, advancing the ordered cursor only through the prefix.
      const direct = more && !blind && updates.findLast((row) => addressed(row, parents))
      if (direct && !batch.includes(direct)) {
        batch.pop()
        through = batch.at(-1)!.seq
        batch.push(direct)
        deliveredAhead.add(direct.seq)
      } else through = (more ? batch : rows).at(-1)?.seq ?? through
      for (const seq of deliveredAhead) if (seq <= through) deliveredAhead.delete(seq)
    }
    // History moves backwards independently of the unread cursor. Do not
    // expose even the existence of peer messages to blind reviewers.
    if (direction !== 'new' && !blind) before = batch[0]?.seq ?? 0
    const hasEarlier = before > 0 && [...visible.keys()].some((seq) => seq < before)
    for (const [key, parent] of offered) if (!visible.has(parent.seq)) offered.delete(key)
    const pageIds = direction === 'initial' ? included : new Set<number>()
    const grouped = new Map<number, WorkUpdate[]>()
    for (const update of batch) {
      pageIds.add(update.seq)
      if (update.replyTo !== undefined) pageIds.add(update.replyTo)
      const id = update.replyTo ?? update.seq
      let group = grouped.get(id)
      if (!group) grouped.set(id, (group = []))
      if (update.replyTo !== undefined) group.push(update)
    }
    function offer(row: WorkUpdate) {
      if (row.agent === member || row.kind === 'reaction') return
      const target = scope + '/' + row.seq
      if (!offered.has(target)) offered.set(target, { ...row })
      return target
    }
    const messages = Array.from(grouped, ([id, replies]) => {
      const row = visible.get(id)!
      const target = offer(row)
      return {
        target,
        from: row.name,
        message: row.text,
        ...(target && image?.(row) ? { screenshot: true } : {}),
        responses: replies.length
          ? replies.map((r) => ({ from: r.name, message: r.text, target: offer(r) }))
          : undefined,
      }
    })
    for (const post of human) messages.push({ ...post, responses: undefined })
    if (direction === 'initial' && hasEarlier && !blind && crew) {
      const answered = new Set<number>()
      for (let i = updates.length - 1; i >= 0; i--) {
        const row = updates[i]
        if (row.agent === member && row.kind === 'reply' && row.replyTo !== undefined)
          answered.add(row.replyTo)
        if (!included.has(row.seq) && !answered.has(row.seq) && addressed(row, parents)) {
          missedRequest = row.seq
          break
        }
      }
    }
    if (direction !== 'initial' && pageIds.size) onRead?.(pageIds)
    return { messages, more, ...(hasEarlier && { hasEarlier: true }) }
  }
  const initial = page('initial')
  // Retransmission of a tool call must not advance the cursor twice.
  const receipts = new Map<string, ReturnType<typeof page>>()
  function read(callId: string, direction: 'new' | 'earlier' = 'new') {
    if (!active()) return empty
    const prior = receipts.get(callId)
    if (prior) return prior
    const result = page(direction)
    if (direction === 'new') notice = result.more ? 'general' : 'listening'
    receipts.set(callId, result)
    return result
  }
  // One general notice can be upgraded by a direct request. A worker
  // ignoring background updates must still hear a question addressed to them.
  let notice: 'listening' | 'general' | 'direct' = 'listening'
  let inspected = through
  function notify(): IssueNotice {
    if (blind || !active()) return false
    if (mailbox?.notify()) return 'human'
    if (notice === 'direct') return false
    const latest = rows.at(-1)?.seq ?? 0
    const after = Math.max(through, inspected)
    if (latest <= after) return false
    inspected = latest
    const { messages, parents } = issueExchanges(rows)
    let general = false
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i]
      if (row.seq <= after) break
      if (deliveredAhead.has(row.seq)) continue
      if (row.agent === member) {
        if (isRoomReply(row) && messages.has(row.seq)) general = true
        continue
      }
      // Do not wake a worker for ambient chatter or acknowledgement chains.
      if (row.kind !== 'finding' && row.kind !== 'handoff' && row.kind !== 'reply') continue
      if (!messages.has(row.seq)) continue
      if (addressed(row, parents)) {
        notice = 'direct'
        return notice
      }
      if (row.replyTo === undefined) general = true
    }
    if (!general || notice !== 'listening') return false
    notice = 'general'
    return notice
  }
  return { initial, read, offered, notify, included, missedRequest }
}
