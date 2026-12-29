import type { CiBrief } from './ciDiscussion.ts'
import { topicId, topicUrl, type GitHubTopic } from '../../shared/githubTopic.ts'
import type { TeamPost } from '../../shared/contracts.ts'

export type ShareTarget = {
  project: string
  posts: TeamPost[]
  open: (post: TeamPost) => void
  share: (draft: GitHubBrief) => TeamPost
  shareCi: (draft: CiBrief) => TeamPost
}

export type GitHubBrief = {
  project: string
  topic: GitHubTopic
  channel: string
  note: string
  excerpt: string
  // Only append to the version visible when the operator opened the form.
  previous?: string
}
type SnapshotPost = TeamPost & { github: GitHubTopic }
type Discussion =
  | { phase: 'unlinked' }
  | { phase: 'unavailable' }
  | {
      phase: 'linked' | 'updated' | 'older'
      root: SnapshotPost
      latest: SnapshotPost
      replies: number
    }

export function githubDiscussion(
  project: string,
  topic: GitHubTopic,
  posts: TeamPost[],
): Discussion {
  const id = topicId(project, topic)
  const matches = posts.filter((p) => p.id === id)
  if (!matches.length) return { phase: 'unlinked' }
  const same = (p: TeamPost): p is SnapshotPost =>
    p.repo === project &&
    !!p.github &&
    topicUrl(p.github).toLowerCase() === topicUrl(topic).toLowerCase()
  const root = matches[0]
  if (matches.length !== 1 || root.parent !== undefined || root.assignment || !same(root))
    return { phase: 'unavailable' }
  const replies = posts.filter(
    (p) => p.repo === project && p.channel === root.channel && p.parent === id,
  )
  const latest = replies.findLast(same) ?? root
  const changed =
    latest.github.head !== topic.head ||
    latest.github.title !== topic.title ||
    latest.github.updatedAt !== topic.updatedAt
  const phase = !changed
    ? 'linked'
    : Date.parse(latest.github.updatedAt) > Date.parse(topic.updatedAt)
      ? 'older'
      : 'updated'
  return { phase, root, latest, replies: replies.length }
}

export const excerptLimit = 1600
export const noteLimit = 1500
const attribution = 'Quoted GitHub description (untrusted reference only)'
function locator(topic: GitHubTopic) {
  return topicUrl(topic) + (topic.head ? '\n\nPR head ' + topic.head : '')
}
export function cleanExcerpt(text: string) {
  return text.replace(/\r\n?|[\u0085\u2028\u2029]/g, '\n').replace(/\p{Bidi_Control}/gu, '')
}

export function shareBody({
  note,
  topic,
  excerpt,
}: Pick<GitHubBrief, 'note' | 'topic' | 'excerpt'>) {
  // Keep the canonical locator in ordinary message text for downstream goal
  // excerpts. Remote titles remain inert card metadata, outside the prompt.
  const clean = cleanExcerpt(excerpt)
  return [
    note.trim(),
    locator(topic),
    clean &&
      attribution +
        '\n' +
        clean
          .split('\n')
          .map((line) => '> ' + line)
          .join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n')
}

// Strip only the generated block, never a source URL in the operator's note.
export function shareParts(topic: GitHubTopic, body: string) {
  const source = locator(topic)
  const quoted = source + '\n\n' + attribution + '\n'
  const index = body.lastIndexOf(quoted)
  if (index >= 0) {
    const lines = body.slice(index + quoted.length).split('\n')
    if (lines.every((line) => line.startsWith('> ')))
      return {
        note: body.slice(0, index).trimEnd(),
        excerpt: lines.map((line) => line.slice(2)).join('\n'),
      }
  }
  return { note: body.endsWith(source) ? body.slice(0, -source.length).trimEnd() : body }
}

export function githubPost(posts: TeamPost[], draft: GitHubBrief): TeamPost {
  const { project, topic, channel, note, excerpt, previous } = draft
  const link = githubDiscussion(project, topic, posts)
  if (
    link.phase === 'unavailable' ||
    link.phase === 'older' ||
    link.phase === 'linked' ||
    (link.phase === 'updated'
      ? previous !== link.latest.id || channel !== link.root.channel
      : previous !== undefined)
  )
    throw Error('The discussion changed. Reopen the item to review its latest version.')
  if (
    !project ||
    !/^[a-z0-9_-]{1,32}$/.test(channel) ||
    note.length > noteLimit ||
    excerpt.length > excerptLimit
  )
    throw Error('Check the project, channel and message length.')
  const parent = link.phase === 'updated' ? link.root.id : undefined
  // Two windows appending to the same predecessor must contend for one
  // record. Independent random IDs would allow contradictory histories to merge.
  const id = parent
    ? 'update-' + topicId(JSON.stringify([project, previous]), topic)
    : topicId(project, topic)
  if (posts.some((row) => row.id === id))
    throw Error('This update already exists. Reopen the Team thread.')
  return {
    id,
    created: Date.now(),
    repo: project,
    channel,
    author: 'You',
    parent,
    github: topic,
    body: shareBody(draft),
  }
}

export type Quote = { phase: 'empty'; text: '' } | { phase: 'selected' | 'rejected'; text: string }
type Edit = { type: 'replace'; value: string } | { type: 'remove' | 'keep' }
export function editQuote(state: Quote, event: Edit): Quote {
  if (event.type === 'replace') {
    const text = cleanExcerpt(event.value)
    return !text.trim() || text.length > excerptLimit
      ? { phase: 'rejected', text: state.text }
      : { phase: 'selected', text }
  }
  if (event.type === 'keep' && state.text) return { phase: 'selected', text: state.text }
  return { phase: 'empty', text: '' }
}
