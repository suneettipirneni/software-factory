import type { ChannelRead, WorkUpdate } from '../../shared/production/contracts.ts'
import { issueExchanges } from '../../shared/production/issueExchanges.ts'
import { isReactionEmoji } from '../../shared/teamUpdate.ts'

export type PublicLine = { seq: number; author?: string; text?: string }

// Resolve against the current ticket on every refresh. Never borrow an
// adjacent message when a row expires or expose a tool event or operator body.
export function channelReads(log: WorkUpdate[], history: ChannelRead[]) {
  const { unique, messages, parents } = issueExchanges(log)
  function line(seq: number, row?: WorkUpdate): PublicLine {
    return row ? { seq, author: row.name, text: row.text } : { seq }
  }
  function publicMessage(seq: number) {
    const row = unique.get(seq)
    return (
      messages.get(seq) ??
      (row && parents.has(row) && row.kind === 'reaction' && isReactionEmoji(row.text)
        ? row
        : undefined)
    )
  }
  function response(read: ChannelRead) {
    const seq = read.response
    if (seq === undefined || (read.outcome !== 'reply' && read.outcome !== 'reaction')) return
    const row = unique.get(seq)
    if (!row || row.name !== read.agent) return line(seq)
    const operator = read.target === undefined && read.human > 0
    const valid = operator
      ? read.outcome === 'reaction'
        ? row.kind === 'reaction' && row.humanReaction
        : row.kind === 'finding' && row.to === 'You'
      : read.target !== undefined &&
        parents.get(row)?.seq === read.target &&
        row.kind === read.outcome
    if (!valid || (read.outcome === 'reaction' && !isReactionEmoji(row.text))) return line(seq)
    return line(seq, row)
  }
  return history
    .map((read) => {
      const triggers = new Set(read.triggers)
      const context = new Set(read.context)
      const target = read.target
      const incoming = [...triggers].map((seq) => ({
        ...line(seq, messages.get(seq)),
        targeted: target === seq,
        included: context.has(seq),
        earlier: read.earlier.includes(seq),
      }))
      const other = [...context].filter((seq) => !triggers.has(seq))
      const earlier = [...new Set(read.earlier)].filter(
        (seq) => !context.has(seq) && !triggers.has(seq),
      )
      return {
        // An in-flight read keeps its disclosure when the outcome arrives.
        id: JSON.stringify([read.at, read.triggers, read.human]),
        read,
        incoming,
        response: response(read),
        context: other.map((seq) => line(seq, publicMessage(seq))),
        earlier: earlier.map((seq) => line(seq, messages.get(seq))),
      }
    })
    .reverse()
}
