import type { TeamPost } from '../../shared/contracts.ts'
import { issueChannels, type BoardRooms } from '../../shared/production/issueChannels.ts'
import { matchesHuman, type HumanTarget } from '../../shared/teamUpdate.ts'
import type { Ticket } from '../../shared/production/contracts.ts'

export type IssuePeople = (fresh: boolean) => TeamPost[]

// Resolve the identical room used by the renderer, including renamed rooms and
// reverse board links. No caller can supply a channel name to a worker.
export function issuePeople(
  project: string,
  ticket: Ticket,
  posts: () => TeamPost[],
  board: () => BoardRooms | undefined,
): IssuePeople {
  // The first worklog entry moves as old activity expires. Freeze the
  // admission boundary so sending a reply cannot hide its own parent.
  const since =
    ticket.origins?.find((o) => o.kind === 'team')?.thread.messages.at(-1)?.created ??
    ticket.worklog?.[0]?.at ??
    0
  let last = -Infinity
  let cached: TeamPost[] = []
  return (fresh) => {
    const now = performance.now()
    if (!fresh && now - last < 1000) return cached
    try {
      const all = posts()
      const room = [
        ...issueChannels(project, all, [ticket], ticket.boardIssue ? undefined : board()).values(),
      ][0]
      if (!room) return (cached = [])
      const index = new Map<string, TeamPost | null>()
      for (const p of all) if (p.repo === project) index.set(p.id, index.has(p.id) ? null : p)
      cached = Array.from(index.values()).filter(
        (p): p is TeamPost =>
          !!p &&
          p.channel === room.anchor.channel &&
          p.author === 'You' &&
          !p.localOnly &&
          !p.parent &&
          !p.assignment &&
          p.task === undefined &&
          p.created >= since &&
          !p.quoted &&
          (!p.contextIds || p.channelMode === 'conversation' || p.channelMode === 'group') &&
          !p.memoryReceipt &&
          !p.skillReceipt &&
          !p.guideFor &&
          p.body.length <= 9000 &&
          p.body.trim().length > 0,
      )
      last = now
      return cached
    } catch {
      // A missing board never redirects a reply or interrupts the build.
      cached = []
      return cached
    }
  }
}

export function operatorMailbox(
  agent: string,
  source: IssuePeople,
  clean: (text: string) => string | undefined,
  focus?: string,
) {
  const offered = new Map<string, HumanTarget>()
  let latest: string | undefined
  let alerted = false
  const unseen = () =>
    source(false).filter((p) => {
      const prior = offered.get(p.id)
      return (
        (!prior || !matchesHuman(p, prior)) &&
        matchesHuman(p, { agent, channel: p.channel, body: p.body, created: p.created }) &&
        !!clean(p.body)
      )
    })
  function read() {
    alerted = false
    const available = unseen().sort((a, b) => a.created - b.created)
    const rows = available.slice(-8)
    const addressed = focus && available.find((p) => p.id === focus)
    if (addressed && !rows.includes(addressed)) rows.unshift(addressed)
    return rows.map((p) => {
      offered.set(p.id, { agent, channel: p.channel, body: p.body, created: p.created })
      if (!latest || offered.get(latest)!.created <= p.created) latest = p.id
      return { target: 'post/' + p.id, from: 'You', message: clean(p.body)! }
    })
  }
  function resolve(to: string) {
    const post = to === 'You' ? latest : to.slice(5)
    if (!post) return
    const target = offered.get(post)
    if (!target) return
    const p = source(true).find((row) => row.id === post)
    if (p && matchesHuman(p, target)) return { post, target }
  }
  function notify() {
    if (alerted || !unseen().length) return false
    alerted = true
    return true
  }
  return { read, resolve, notify }
}
