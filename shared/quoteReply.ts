import type { TeamPost, QuotedReply } from './contracts.ts'

export function quoteReply(p: TeamPost): QuotedReply {
  return {
    id: p.id,
    author: p.author,
    created: p.created,
    body: p.body.slice(0, 1800).replace(/[\uD800-\uDBFF]$/, ''),
  }
}

export function matchesQuote(p: TeamPost, quote: QuotedReply) {
  return (
    p.id === quote.id &&
    p.author === quote.author &&
    p.created === quote.created &&
    quoteReply(p).body === quote.body
  )
}
