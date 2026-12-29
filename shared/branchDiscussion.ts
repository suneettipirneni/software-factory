import { branchContext, branchTopic, branchTopicId, type BranchTopic } from './branchTopic.ts'
import type { TeamPost } from './contracts.ts'

type Discussion =
  | { phase: 'unlinked' }
  | { phase: 'unavailable' }
  | { phase: 'linked'; root: TeamPost; replies: number }

export const validChannel = /^[a-z0-9_-]{1,32}$/

export function branchDiscussion(
  project: string,
  topic: BranchTopic,
  posts: TeamPost[],
): Discussion {
  const parsed = branchTopic.safeParse(topic)
  if (!project.trim() || !parsed.success) return { phase: 'unavailable' }
  const id = branchTopicId(project, parsed.data)
  const matches = posts.filter((p) => p.id === id)
  if (!matches.length) return { phase: 'unlinked' }
  const root = matches[0]
  const saved = branchTopic.safeParse(root.branch)
  if (
    matches.length !== 1 ||
    root.repo !== project ||
    root.parent !== undefined ||
    root.assignment ||
    root.github ||
    root.author !== 'You' ||
    !validChannel.test(root.channel) ||
    !saved.success ||
    branchContext(saved.data) !== branchContext(parsed.data)
  )
    return { phase: 'unavailable' }
  const replies = posts.filter(
    (p) => p.repo === project && p.channel === root.channel && p.parent === id,
  )
  return { phase: 'linked', root, replies: replies.length }
}
