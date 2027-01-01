import { isSocial, type TeamUpdate } from './teamUpdate.ts'

type Turn = {
  id: number
  repo: string
  job?: string
  base?: unknown
  profile?: string
  lastEvent?: unknown
  createdAt?: unknown
  startedAt?: unknown
  following?: boolean
  outcome?: string
  goal?: string
  handoff?: { channel: string; discussion?: string }
  side?: boolean
  title: string
  entries: {
    kind: string
    text: string
    streaming?: unknown
    time?: unknown
    teamUpdate?: TeamUpdate
    steeringId?: unknown
  }[]
}

// A resume replaces the job and outcome. Pin the previous answer by position
// on the new prompt, without duplicating the response or changing the prompt.
export type SessionResult =
  | { job: string; index: number; note: string; noteIndex: number }
  | { job: string; index: number; author: string; created: number }

export function completedResult(turn: Turn): SessionResult | undefined {
  if (
    !turn.job ||
    turn.following ||
    turn.outcome !== 'completed' ||
    turn.goal ||
    turn.handoff ||
    turn.side
  )
    return
  const start = turn.base ?? 0
  if (typeof start !== 'number' || !Number.isSafeInteger(start) || start < 0) return
  const index = turn.entries.findLastIndex(
    (e) => e.kind !== 'status' || (!!e.teamUpdate && !isSocial(e.teamUpdate)),
  )
  const final = turn.entries[index]
  if (index < start || final.kind !== 'assistant' || final.streaming) return
  const text = final.text.trim()
  if (!text || text === turn.title.trim()) return
  let latest: TeamUpdate | undefined
  let noteIndex = -1
  for (let i = start; i < index; i++) {
    const entry = turn.entries[i]
    if (entry.kind === 'user' && !entry.steeringId) return
    const note = entry.teamUpdate
    if (
      !note ||
      isSocial(note) ||
      entry.kind !== 'status' ||
      note.job !== turn.job ||
      note.source !== turn.id ||
      note.repo !== turn.repo ||
      (turn.profile && note.author !== turn.profile)
    )
      continue
    if (note.body.trim() === text) return
    if (!latest || latest.created <= note.created) {
      latest = note
      noteIndex = i
    }
  }
  if (!latest) {
    const timestamp = typeof final.time === 'string' ? Date.parse(final.time) : NaN
    const created = [timestamp, turn.lastEvent, turn.startedAt, turn.createdAt].find(
      (value): value is number =>
        typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value > 0 &&
        value <= 8640000000000000,
    )
    if (!created) return
    return { job: turn.job, index, author: turn.profile || 'Builder', created }
  }
  if (latest.kind === 'blocker') return
  return { job: turn.job, note: latest.id, noteIndex, index }
}

export function sessionPrompt(text: string, previous?: Turn) {
  const previousResult = previous && completedResult(previous)
  const prior =
    previous?.entries
      .slice(typeof previous.base === 'number' ? previous.base : 0)
      .flatMap(({ teamUpdate: n }) =>
        n?.human && n.job === previous.job && n.source === previous.id ? [n] : [],
      ) ?? []
  const [first, ...rest] = prior
  const handoff = previous?.handoff
  // Pin only messages admitted to the original discussion. A resumed job
  // cannot adopt earlier replies by changing its current channel or profile.
  const team =
    previous?.job && handoff?.discussion
      ? previous.entries
          .slice(typeof previous.base === 'number' ? previous.base : 0)
          .flatMap(({ kind, text, teamUpdate: n }) =>
            kind === 'status' &&
            n &&
            !n.human &&
            n.job === previous.job &&
            n.source === previous.id &&
            n.repo === previous.repo &&
            n.body === text &&
            (!previous.profile || previous.profile === n.author)
              ? [n.id]
              : [],
          )
      : []
  return {
    kind: 'user' as const,
    text,
    ...(first && {
      previousHuman: {
        job: first.job,
        note: first.id,
        ...(rest.length && { additional: rest.map((n) => n.id) }),
      },
    }),
    ...(team.length &&
      previous?.job &&
      handoff?.discussion && {
        previousTeam: {
          job: previous.job,
          channel: handoff.channel,
          discussion: handoff.discussion,
          notes: team,
        },
      }),
    ...(previousResult && { previousResult }),
  }
}
