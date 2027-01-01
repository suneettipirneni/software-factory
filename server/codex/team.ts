import { randomUUID } from 'node:crypto'
import type { NoticeOrigin } from '../../shared/friction.ts'
import { isSocial, teamUpdateInput, type TeamUpdate } from '../../shared/teamUpdate.ts'
import type { Request } from './protocol.ts'

type Receipt = { success: boolean; text: string }
type Publication = { phase: 'open' | 'full'; notes: Map<string, TeamUpdate> } | { phase: 'closed' }

// Live calls and replay advance through the same acknowledgment states.
// A substantive follow-up can clear a blocker, but never reset a spent turn.
export function acknowledgmentState(notes: TeamUpdate[]) {
  if (notes.some(isSocial)) return 'spent'
  return notes.at(-1)?.kind === 'blocker' ? 'blocked' : 'available'
}

// A tool call has no authority over its author or destination. The job event
// is the only persisted copy, so losing a renderer never requires another post.
export function publisher(
  origin: NoticeOrigin,
  job: string,
  append: (note: TeamUpdate) => boolean,
  parents: Request['teamParents'] = [],
  human?: ReturnType<typeof import('./humanChat.ts').humanChat>,
) {
  let state: Publication = { phase: 'open', notes: new Map() }
  const calls = new Map<string, string>()
  return (id: string, args: unknown): Receipt => {
    if (state.phase === 'closed') return { success: false, text: 'Team journal unavailable.' }
    const input = teamUpdateInput.safeParse(args)
    if (!input.success || !id || id.length > 512)
      return {
        success: false,
        text: 'Check the kind and body. Reactions need one emoji and social notes allow 160 characters. Both need replyTo.',
      }
    const social = isSocial(input.data)
    // Legacy assignments recorded IDs without author or outcome checks.
    const targets = Array.isArray(parents)
      ? social
        ? []
        : parents
      : social
        ? parents.social
        : parents.work
    const key = publicationKey(input.data)
    if (calls.get(id) === key) return { success: true, text: 'Already posted to Team.' }
    const target = social && input.data.replyTo && human?.resolve(input.data.replyTo)
    if (!target && input.data.replyTo && !targets.includes(input.data.replyTo))
      return { success: false, text: 'Only reply to a note in this assignment.' }
    const prior = calls.get(id)
    if (prior && prior !== key)
      return { success: false, text: 'A call ID cannot replace a previous note.' }
    if (state.notes.has(key) || (!Array.isArray(parents) && parents.posted.includes(key))) {
      calls.set(id, key)
      return { success: true, text: 'Already posted to Team.' }
    }
    if (state.phase === 'full') return { success: false, text: 'Four Team notes already posted.' }
    if (social && acknowledgmentState([...state.notes.values()]) !== 'available')
      return {
        success: false,
        text: 'Only one acknowledgment per turn, before any open blocker.',
      }
    const update = {
      ...input.data,
      ...(target && { human: target }),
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
