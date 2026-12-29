import type { TeamPost } from '../../shared/contracts.ts'
import type { GoalSource } from '../../shared/goalSource.ts'
import type { Goal } from '../../shared/loops.ts'
import { assertGoalSource, contextLimit } from '../../shared/goalSource.ts'

export type ThreadSelection = {
  channel: string
  root: string
  selected: string
  options: GoalSource['messages']
}

export function threadSelection(p: TeamPost, posts: TeamPost[]): ThreadSelection | undefined {
  const root = p.parent ?? p.id
  const rows = posts.filter(
    (row) =>
      row.repo === p.repo &&
      row.channel === p.channel &&
      !row.assignment &&
      (row.id === root || row.parent === root),
  )
  if (!rows.some((row) => row.id === root && !row.parent) || !rows.some((row) => row.id === p.id))
    return
  return {
    channel: p.channel,
    root,
    selected: p.id,
    options: rows
      .filter((row) => row.author !== 'Factory' && !!row.body.trim())
      .map(({ id, author, created, body }) => ({ id, author, created, body })),
  }
}

export function threadSnapshot(
  thread: ThreadSelection,
  ids: string[],
  excerpt?: [number, number],
): GoalSource {
  const { options, ...origin } = thread
  const messages = options
    .filter((m) => ids.includes(m.id))
    .map((m) => {
      if (m.id !== thread.selected || m.body.length <= contextLimit) return m
      const [start, end] = excerpt ?? [0, 0]
      return { ...m, excerptStart: start, body: m.body.slice(start, end) }
    })
  return { ...origin, messages }
}

// A receipt is a projection of the goal, not another independently saved post.
// Never attach it to a reused thread or to a second project with matching IDs.
export function currentSource(goal: Goal, posts: TeamPost[]) {
  if (!goal.source) return
  try {
    assertGoalSource(goal.source, goal.repo, posts)
    return goal.source
  } catch {
    return
  }
}
