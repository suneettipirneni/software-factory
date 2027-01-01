import { completedResult, type SessionResult } from '../../shared/sessionResult.ts'
import { canGuide } from '../transcript/steeringDelivery.ts'
import { isSocial, type TeamUpdate } from '../../shared/teamUpdate.ts'
import type { Entry, Task } from '../tasks/types.ts'
import type { Update } from './feed.ts'

export type SessionReply =
  | { type: 'result'; job: string }
  | { type: 'steering'; requestId: string; blockerId?: string }
  | {
      type: 'note'
      update: TeamUpdate
      archived?: boolean
      answeredBy?: string
      state: 'history' | 'current' | 'superseded' | 'conversation'
    }

// The inbox also renders on clock and selection changes. Index immutable
// transcript snapshots once, but recheck job and project scope on every read.
type Candidate = { index: number; entry: Entry }
const indexed = new WeakMap<Entry[], Candidate[]>()
function candidates(entries: Entry[], saved: TeamUpdate[] = []) {
  const journal = indexReplies(entries)
  if (!saved.length) return journal
  return journal.concat(
    saved.map((teamUpdate) => ({
      index: entries.length,
      entry: { kind: 'status' as const, text: teamUpdate.body, teamUpdate },
    })),
  )
}
function indexReplies(entries: Entry[]) {
  const cached = indexed.get(entries)
  if (cached) return cached
  const positions: Candidate[] = []
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].teamUpdate || entries[i].kind === 'user')
      positions.push({ index: i, entry: entries[i] })
  }
  indexed.set(entries, positions)
  return positions
}

// A resumed task keeps the old journal before base. Preserve original author,
// time and ID there, but never let an earlier job block the current session.
export function sessionReplies(
  task: Task,
  channel: string,
  parent: string,
  seen: Set<string>,
  saved?: TeamUpdate[],
) {
  const replies: Update[] = []
  if (task.source !== 'Codex' || task.side || !task.job) return replies
  const source = { repo: task.repo, channel, parent, task: task.id }
  function publish(pin: Extract<SessionResult, { author: string }>) {
    const final = task.entries[pin.index]
    const id = 'session-result-' + pin.job
    if (seen.has(id) || final?.kind !== 'assistant' || final.streaming || !final.text.trim()) return
    const text = final.text.trim()
    const long = text.length > 900
    seen.add(id)
    replies.push({
      ...source,
      id,
      entryIndex: pin.index,
      author: pin.author,
      created: pin.created,
      body: long
        ? text
            .slice(0, 899)
            .replace(/[\uD800-\uDBFF]$/, '')
            .trimEnd() + '…'
        : text,
      sessionResult: long ? text : undefined,
      reply: { type: 'result', job: pin.job },
    })
  }
  const blockers = new Map<string, Extract<SessionReply, { type: 'note' }>>()
  const prior = new Map<number, Update>()
  let start = 0
  let latest: Extract<SessionReply, { type: 'note' }> | undefined
  const entries = candidates(task.entries, saved)
  const archived = new Set<number>()
  if (task.handoff?.discussion && task.base) {
    let pin: Entry['previousTeam']
    let ids = new Set<string>()
    for (let i = entries.length - 1; i >= 0; i--) {
      const { index, entry } = entries[i]
      if (index >= task.base) continue
      if (entry.kind === 'user' && !entry.steeringId) {
        pin = entry.previousTeam
        ids = new Set(pin?.notes)
        continue
      }
      const n = entry.teamUpdate
      if (
        pin &&
        pin.channel === channel &&
        pin.channel === task.handoff.channel &&
        pin.discussion === task.handoff.discussion &&
        n &&
        n.job === pin.job &&
        n.body === entry.text &&
        ids.has(n.id)
      )
        archived.add(index)
    }
  }
  for (const { index, entry } of entries) {
    if (entry.kind === 'user' && !entry.steeringId) {
      const pin = entry.previousResult
      if (
        pin &&
        !task.goal &&
        !task.handoff &&
        index < (task.base ?? 0) &&
        pin.job !== task.job &&
        pin.index >= start &&
        pin.index < index
      ) {
        if ('author' in pin) {
          if (!prior.size) publish(pin)
        } else {
          const note = prior.get(pin.noteIndex)
          const final = task.entries[pin.index]
          if (
            pin.noteIndex < pin.index &&
            note?.reply?.type === 'note' &&
            note.reply.update.id === pin.note &&
            note.reply.update.job === pin.job &&
            note.reply.update.kind !== 'blocker' &&
            final?.kind === 'assistant' &&
            !final.streaming &&
            final.text.trim() !== note.body.trim()
          )
            note.sessionResult = final.text.trim()
        }
      }
      prior.clear()
      start = index + 1
      continue
    }
    if (entry.kind === 'user' && entry.steeringId && entry.text.trim()) {
      const id = 'steering-' + entry.steeringId
      if (seen.has(id)) continue
      seen.add(id)
      const time = Date.parse(entry.time ?? '')
      const question = entry.blockerId ? blockers.get(entry.blockerId) : undefined
      const receipt: SessionReply = { type: 'steering', requestId: entry.steeringId }
      if (
        question &&
        !question.answeredBy &&
        (question.state === 'history') === index < (task.base ?? 0)
      ) {
        question.answeredBy = id
        receipt.blockerId = question.update.id
      }
      replies.push({
        ...source,
        id,
        author: 'You',
        body: entry.text,
        created: Number.isFinite(time) ? time : (task.createdAt ?? 0),
        entryIndex: index,
        reply: receipt,
      })
      continue
    }
    const note = entry.teamUpdate
    if (entry.kind !== 'status' || !note || note.source !== task.id || note.repo !== task.repo)
      continue
    const history = index < task.entries.length && index < (task.base ?? 0)
    if (note.human) continue
    if (history && isSocial(note) && !archived.has(index)) continue
    if (!history && task.profile && note.author !== task.profile) continue
    if (history ? note.job === task.job : note.job !== task.job) continue
    const id = 'team-update-' + note.id
    if (seen.has(id)) continue
    seen.add(id)
    const reply: Extract<SessionReply, { type: 'note' }> = {
      type: 'note',
      update: note,
      ...(archived.has(index) && { archived: true }),
      state: isSocial(note) ? 'conversation' : history ? 'history' : 'current',
    }
    if (note.kind === 'blocker') blockers.set(note.id, reply)
    if (reply.state === 'current') {
      // A partial replay may be followed by older goal checkpoint notes.
      if (latest && latest.update.created > note.created) reply.state = 'superseded'
      else {
        if (latest) latest.state = 'superseded'
        latest = reply
      }
    }
    const row: Update = {
      ...source,
      id,
      entryIndex: index < task.entries.length ? index : undefined,
      author: note.author,
      body: note.body,
      created: note.created,
      reply,
    }
    if (reply.state === 'history') prior.set(index, row)
    replies.push(row)
  }
  const result = completedResult(task)
  if (result && 'author' in result) {
    if (!latest) publish(result)
  } else if (result && latest?.update.id === result.note) {
    const target = replies.find((row) => row.reply === latest)
    if (target) target.sessionResult = task.entries[result.index].text.trim()
  }
  return replies
}

export function steerTargets(root: Update | undefined, rows: Update[]): Task[] {
  if (!root || root.parent !== undefined) return []
  const jobs = new Set<string>()
  const sessions = new Set<number>()
  const duplicateJobs = new Set<string>()
  const duplicateSessions = new Set<number>()
  const candidates: Task[] = []
  for (const p of rows) {
    const t = p.work
    if (
      !t ||
      p.repo !== root.repo ||
      t.repo !== root.repo ||
      p.channel !== root.channel ||
      (p.parent === undefined ? p.id !== root.id : p.parent !== root.id)
    )
      continue

    // A stale or completed work row can still contradict a live identity.
    // Notes and steering receipts reference a task but never own a session.
    if (sessions.has(t.id)) duplicateSessions.add(t.id)
    sessions.add(t.id)
    if (t.job) {
      if (jobs.has(t.job)) duplicateJobs.add(t.job)
      jobs.add(t.job)
    }
    if (p.task !== undefined && p.task !== t.id) {
      duplicateSessions.add(p.task)
      duplicateSessions.add(t.id)
      continue
    }
    if (
      canGuide(t) &&
      t.job?.trim() &&
      p.phase === 'Active' &&
      !t.paused &&
      (!t.outcome || t.outcome === 'running') &&
      t.stage !== 'Done' &&
      t.stage !== 'Queued'
    )
      candidates.push(t)
  }
  return candidates.filter((t) => !duplicateSessions.has(t.id) && !duplicateJobs.has(t.job!))
}

export function steerTarget(root: Update | undefined, rows: Update[]) {
  const targets = steerTargets(root, rows)
  return targets.length === 1 ? targets[0] : undefined
}

export type Recipient =
  | { phase: 'initial' }
  | { phase: 'choose' }
  | { phase: 'selected'; job: string }
  | { phase: 'lost'; job: string }

type RecipientEvent =
  { type: 'observe'; jobs: string[] } | { type: 'select'; jobs: string[]; job: string }

export function recipientTransition(state: Recipient, event: RecipientEvent): Recipient {
  const { jobs } = event
  const eligible = (job: string) =>
    !!job.trim() && jobs.includes(job) && jobs.indexOf(job) === jobs.lastIndexOf(job)

  if (event.type === 'select') {
    if (!eligible(event.job) || (state.phase === 'selected' && state.job === event.job))
      return state
    return { phase: 'selected', job: event.job }
  }
  switch (state.phase) {
    case 'initial':
      if (jobs.length > 1) return { phase: 'choose' }
      return jobs.length && eligible(jobs[0]) ? { phase: 'selected', job: jobs[0] } : state
    case 'selected':
      return eligible(state.job) ? state : { phase: 'lost', job: state.job }
    case 'choose':
    case 'lost':
      return state
  }
}
