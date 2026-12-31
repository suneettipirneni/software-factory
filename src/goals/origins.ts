import { assertGoalSource } from '../../shared/goalSource.ts'
import type { Ticket } from '../../shared/production/contracts.ts'
import type { TeamPost } from '../../shared/contracts.ts'
import type { Task } from '../tasks/types.ts'

// Source labels are editable and can collide. Only link back to a verified
// thread snapshot or the original Codex job, including after a retry.
export function sourcePosts(ticket: Pick<Ticket, 'origins'>, posts: TeamPost[], project?: string) {
  if (!project) return []
  return (ticket.origins ?? []).flatMap((origin) => {
    if (origin.kind !== 'team') return []
    try {
      assertGoalSource(origin.thread, project, posts)
    } catch {
      return []
    }
    return posts.filter((p) => p.repo === project && p.id === origin.thread.selected)
  })
}
export function fromTask(
  ticket: Pick<Ticket, 'origins'>,
  task: Pick<Task, 'repo' | 'job' | 'id'>,
  project?: string,
) {
  return (
    task.repo === project &&
    ticket.origins?.some(
      (origin) =>
        origin.kind === 'session' && origin.session === task.id && origin.job === task.job,
    )
  )
}
