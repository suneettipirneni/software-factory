import { randomUUID } from 'node:crypto'
import type { NoticeOrigin } from '../../shared/friction.ts'
import { teamUpdateInput, type TeamUpdate } from '../../shared/teamUpdate.ts'

type Receipt = { success: boolean; text: string }
type Publication = { phase: 'open' | 'full'; notes: Map<string, TeamUpdate> } | { phase: 'closed' }

// A tool call has no authority over its author or destination. The job event
// is the only persisted copy, so losing a renderer never requires another post.
export function publisher(
  origin: NoticeOrigin,
  job: string,
  append: (note: TeamUpdate) => boolean,
  parents: string[] = [],
) {
  let state: Publication = { phase: 'open', notes: new Map() }
  const calls = new Map<string, string>()
  return (id: string, args: unknown): Receipt => {
    if (state.phase === 'closed') return { success: false, text: 'Team journal unavailable.' }
    const input = teamUpdateInput.safeParse(args)
    if (!input.success || !id || id.length > 512)
      return { success: false, text: 'Send only a note kind and a body of 1 to 750 characters.' }
    if (input.data.replyTo && !parents.includes(input.data.replyTo))
      return { success: false, text: 'Only reply to a note in this assignment.' }
    const key = publicationKey(input.data)
    const prior = calls.get(id)
    if (prior && prior !== key)
      return { success: false, text: 'A call ID cannot replace a previous note.' }
    if (state.notes.has(key)) {
      calls.set(id, key)
      return { success: true, text: 'Already posted to Team.' }
    }
    if (state.phase === 'full') return { success: false, text: 'Four Team notes already posted.' }
    const update = {
      ...input.data,
      id: randomUUID(),
      source: origin.source,
      author: origin.reporter,
      repo: origin.repo,
      job,
      created: Date.now(),
    }
    if (!append(update)) {
      state = { phase: 'closed' }
      return { success: false, text: 'Could not persist the Team note.' }
    }
    calls.set(id, key)
    state.notes.set(key, update)
    if (state.notes.size === 4) state.phase = 'full'
    return { success: true, text: 'Posted to this session’s local Team thread.' }
  }
}

// Equal text can answer two different colleagues or escalate a finding.
// Only an exact retry within the same assignment shares a journal entry.
export function publicationKey(note: Pick<TeamUpdate, 'body' | 'kind' | 'replyTo'>) {
  return JSON.stringify([note.kind, note.replyTo, note.body.replace(/\s+/g, ' ')])
}
