import type { IssueChannel } from './issueChannels.ts'
import { verifiedTriage } from '../../shared/issueTriage.ts'
import type { Board } from '../../shared/board.ts'
import type { Update } from './feed.ts'
import type { discussionLinks } from './discussionQuotes.ts'

type Links = Pick<ReturnType<typeof discussionLinks>, 'finalReplies' | 'parents'>

// Snapshot complete, journal-verified exchanges at send time. Plain posts,
// pending questions, session mirrors and partial agent updates stay local.
// An automatic follow-up already has the selected thread. Only carry the
// background available before that thread began, never newer sibling posts.
export function channelHistory(
  repo: string,
  channel: string,
  rows: Update[],
  links: Links,
  beforeThread?: string,
  board?: Board,
  room?: IssueChannel,
) {
  if (channel.startsWith('@')) return
  const scope = rows.filter((p) => p.repo === repo && p.channel === channel)
  const end = beforeThread ? scope.findIndex((p) => p.id === beforeThread) : scope.length
  if (end <= 0) return
  const eligible = new Set(scope.slice(0, end))
  const included = new Set<Update>()
  const lines: string[] = []
  // Conversations in an issue room get the admitted board topic, never the
  // private source conversation or executable output from verification.
  const topic =
    room && room.anchor.repo === repo && room.anchor.channel === channel
      ? JSON.stringify([
          {
            issue: room.issue,
            title: room.ticket.boardSnapshot?.title ?? room.ticket.title,
            status: room.ticket.phase,
          },
        ])
      : undefined
  let remaining = 12000 - (topic ? topic.length + 1 : 0)
  for (let i = end - 1; i >= 0; i--) {
    const answer = scope[i]
    // Carry the same verified manager note and card title the room saw.
    // The Board tool can retrieve the private working details if needed.
    const issue = verifiedTriage(board, answer)
    if (issue) {
      const line = JSON.stringify([
        {
          author: answer.author,
          body: answer.body,
          issue: issue.id,
          title: issue.title,
          status: issue.column,
        },
      ])
      if (line.length + 1 > remaining) break
      lines.unshift(line)
      remaining -= line.length + 1
      continue
    }
    const question = links.finalReplies.get(answer)
    if (!question || question.discussion || question.assignment || question.author !== 'You')
      continue
    const chain = [answer]
    let previous = links.parents.get(answer)
    while (previous && previous !== question && !chain.includes(previous)) {
      chain.push(previous)
      previous = links.parents.get(previous)
    }
    if (previous !== question) continue
    chain.push(question)
    if (chain.some((p) => !eligible.has(p) || included.has(p))) continue
    // Preserve the question and the newest answers even for long roundtables.
    // Budget serialized JSON, since escaped source code can be much longer.
    const excerpts = chain.reverse().map(({ author, body }) => {
      const clipped = body.slice(0, 1400).replace(/[\uD800-\uDBFF]$/, '')
      return { author, body: clipped, ...(clipped.length < body.length ? { clipped: true } : {}) }
    })
    let line = JSON.stringify(excerpts)
    if (line.length + 1 > remaining && lines.length) break
    while (line.length + 1 > remaining && excerpts.length > 2) {
      excerpts.splice(1, 1)
      line = JSON.stringify(excerpts)
    }
    if (line.length + 1 > remaining) break
    lines.unshift(line)
    remaining -= line.length + 1
    for (const row of chain) included.add(row)
  }
  if (topic) lines.unshift(topic)
  return lines.length ? lines.join('\n') : undefined
}
