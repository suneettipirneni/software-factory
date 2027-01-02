import { z } from 'zod'
import { recall, type Exchange } from './recall.ts'
import { workConversation } from './workMessages.ts'
import type { IssueChannel } from './issueChannels.ts'
import { verifiedTriage } from '../../shared/issueTriage.ts'
import type { Board } from '../../shared/board.ts'
import type { Update } from './feed.ts'
import type { discussionLinks } from './discussionQuotes.ts'

type Links = Pick<ReturnType<typeof discussionLinks>, 'finalReplies' | 'parents'>

// Snapshot verified exchanges and standalone operator notes at send time.
// Pending questions, session mirrors and partial agent updates stay local.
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
  query = '',
) {
  if (channel.startsWith('@')) return
  const scope = rows.filter((p) => p.repo === repo && p.channel === channel)
  const end = beforeThread ? scope.findIndex((p) => p.id === beforeThread) : scope.length
  if (end <= 0) return
  const eligible = new Set(scope.slice(0, end).filter((p) => !p.localOnly))
  const ids = new Map<string, number>()
  for (const post of scope.slice(0, end)) ids.set(post.id, (ids.get(post.id) ?? 0) + 1)
  const included = new Set<Update>()
  const exchanges: Exchange[] = []
  // Conversations in an issue room get the admitted board topic, never the
  // private source conversation or executable output from verification.
  const currentRoom =
    room &&
    room.anchor.repo === repo &&
    room.anchor.channel === channel &&
    eligible.has(room.anchor)
  // Use only public statements from the selected issue. No command output,
  // private origins or sibling updates after a thread snapshot.
  const findings =
    currentRoom && !beforeThread
      ? workConversation(room.ticket.worklog ?? [])
          .rows.filter(
            (row) => row.kind === 'finding' || row.kind === 'handoff' || row.kind === 'reply',
          )
          .slice(-5)
          .map((row) => ({
            author: row.name,
            body: row.text.slice(0, 420),
            stage: row.stage,
            seq: row.seq,
            replyTo: row.replyTo,
          }))
      : []
  const topic = currentRoom
    ? JSON.stringify([
        {
          issue: room.issue,
          title: room.ticket.boardSnapshot?.title ?? room.ticket.title,
          status: room.ticket.phase,
          ...(findings.length && { publicUpdates: findings }),
        },
      ])
    : undefined
  const remaining = 12000 - (topic ? topic.length + 1 : 0)
  for (let i = end - 1; i >= 0; i--) {
    const answer = scope[i]
    if (answer.localOnly) continue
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
      exchanges.push({ line, text: [issue.id, issue.title, answer.body].join(' ') })
      continue
    }
    // A note that needed no answer still matters in a later recap. Only the
    // public body goes into context, never quote payloads or assignment data.
    if (
      answer.author === 'You' &&
      !included.has(answer) &&
      !answer.discussion &&
      !answer.assignment &&
      !answer.parent &&
      !answer.quoted &&
      !answer.contextIds &&
      !answer.channelMode &&
      !answer.guideFor &&
      !answer.boardReply &&
      !answer.memoryReceipt &&
      !answer.skillReceipt &&
      answer.task === undefined &&
      answer.body.trim() &&
      ids.get(answer.id) === 1 &&
      z.uuid().safeParse(answer.id).success
    ) {
      const body = answer.body.slice(0, 1400).replace(/[\uD800-\uDBFF]$/, '')
      const line = JSON.stringify([
        {
          author: 'You',
          body,
          standalone: true,
          ...(body.length < answer.body.length && { clipped: true }),
        },
      ])
      exchanges.push({ line, text: body })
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
    while (line.length + 1 > Math.min(5600, remaining) && excerpts.length > 2) {
      excerpts.splice(1, 1)
      line = JSON.stringify(excerpts)
    }
    exchanges.push({ line, text: excerpts.map((p) => p.author + ' ' + p.body).join(' ') })
    for (const row of chain) included.add(row)
  }
  const lines = recall(exchanges, query, remaining)
  if (topic) lines.unshift(topic)
  return lines.length ? lines.join('\n') : undefined
}
