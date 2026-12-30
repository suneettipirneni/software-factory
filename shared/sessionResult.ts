import type { TeamUpdate } from './teamUpdate.ts'

type Turn = {
  id: number
  repo: string
  job?: string
  base?: unknown
  profile?: unknown
  following?: boolean
  outcome?: string
  goal?: string
  handoff?: unknown
  side?: boolean
  title: string
  entries: {
    kind: string
    text: string
    streaming?: unknown
    teamUpdate?: TeamUpdate
    steeringId?: unknown
  }[]
}

// A resume replaces the job and outcome. Pin the previous answer by position
// on the new prompt, without duplicating the response or changing the prompt.
export function completedResult(turn: Turn) {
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
  const index = turn.entries.findLastIndex((e) => e.kind !== 'status' || !!e.teamUpdate)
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
  if (!latest || latest.kind === 'blocker') return
  return { job: turn.job, note: latest.id, noteIndex, index }
}

export function sessionPrompt(text: string, previous?: Turn) {
  const previousResult = previous && completedResult(previous)
  return { kind: 'user' as const, text, ...(previousResult && { previousResult }) }
}
