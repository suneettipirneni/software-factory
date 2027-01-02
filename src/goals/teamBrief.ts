import type { TeamPost } from '../../shared/contracts.ts'
import type { GoalSource } from '../../shared/goalSource.ts'
import type { Goal } from '../../shared/loops.ts'
import { assertGoalSource } from '../../shared/goalSource.ts'

export type ThreadSelection = {
  channel: string
  root: string
  selected: string
  options: GoalSource['messages']
}

export function threadSelection(p: TeamPost, posts: TeamPost[]): ThreadSelection | undefined {
  if (p.author === 'Factory' || !p.body.trim()) return
  const root = p.parent ?? p.id
  const counts = new Map<string, number>()
  for (const row of posts) {
    if (row.repo === p.repo) counts.set(row.id, (counts.get(row.id) ?? 0) + 1)
  }
  const rows = posts.filter(
    (row) =>
      row.repo === p.repo &&
      counts.get(row.id) === 1 &&
      row.channel === p.channel &&
      (!row.localOnly || row.id === p.id) &&
      !row.assignment &&
      (row.id === root || row.parent === root),
  )
  if (
    !rows.some((row) => row.id === root && !row.parent) ||
    !rows.some(
      (row) =>
        row.id === p.id &&
        row.author === p.author &&
        row.body === p.body &&
        row.created === p.created &&
        row.parent === p.parent,
    )
  )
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
