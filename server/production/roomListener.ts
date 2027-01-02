import type { ChannelRead, WorkUpdate } from '../../shared/production/contracts.ts'
import type { Crew, Specialist } from '../../shared/production/staffing.ts'
import { words } from './roomHistory.ts'

// Function words in short observations otherwise look like strong links
// early in a room, before the channel has accumulated enough history.
const common = new Set([
  'with',
  'when',
  'that',
  'from',
  'this',
  'both',
  'have',
  'after',
  'before',
  'does',
  'been',
  'were',
  'then',
  'they',
  'only',
  'still',
  'which',
  'their',
  'than',
  'into',
  'also',
  'same',
  'would',
  'could',
  'there',
  'while',
  'about',
  'them',
  'other',
  'the',
  'and',
  'for',
  'you',
  'was',
  'but',
  'can',
  'has',
  'its',
  'how',
  'any',
  'are',
  'now',
  'what',
  'did',
  'will',
  'our',
  'your',
])

function topic(text: string) {
  const tokens = words(text)
  for (const word of tokens) if (common.has(word)) tokens.delete(word)
  return tokens
}

// One public reader per unaddressed burst. Only a public finding or handoff
// can establish ownership. Otherwise prefer relevant skills, then give a
// different perspective a turn before asking the same manager again.
export function roomListener(
  crew: Crew,
  source: WorkUpdate | undefined,
  visible: Map<number, WorkUpdate>,
  history: ChannelRead[],
  humanText?: string,
) {
  // Public readers have no access to a private review turn. Let a tester
  // answer about their own published observation on the same terms as a builder.
  const qa = crew.reviewers.some((r) => r.id === source?.agent)
  const candidates = [
    qa ? crew.quality : crew.lead,
    crew.delivery,
    ...crew.builders,
    crew.lead,
    crew.quality,
    ...crew.reviewers,
  ].filter(
    (m, i, all): m is Specialist =>
      !!m && m.id !== source?.agent && all.findIndex((person) => person?.id === m.id) === i,
  )
  const text = source?.text ?? humanText
  if (!text) return { member: candidates[0] }
  const prior = [...visible.values()]
    .filter(
      (r) =>
        (!source || r.seq < source.seq) &&
        r.to !== 'You' &&
        (r.kind === 'finding' || r.kind === 'handoff'),
    )
    .slice(-64)
  const terms = topic(text)
  const counts = new Map<string, number>()
  const observations = prior.map((row) => {
    const tokens = topic(row.text)
    for (const token of tokens) counts.set(token, 1 + (counts.get(token) ?? 0))
    return { row, tokens }
  })
  // Compare both sides by binary TF-IDF cosine. A long status update sharing
  // a few generic words shouldn't claim an unrelated future conversation.
  const weight = (term: string) =>
    (1 + Math.log((prior.length + 1) / ((counts.get(term) ?? 0) + 1))) ** 2
  const magnitude = (tokens: Set<string>) => {
    let total = 0
    for (const term of tokens) total += weight(term)
    return Math.sqrt(total || 1)
  }
  const querySize = magnitude(terms)
  const minimumSimilarity = 0.2
  const recent = history
    .filter(
      (h) =>
        h.outcome !== 'cancelled' &&
        h.outcome !== 'failed' &&
        h.outcome !== 'stale' &&
        (h.human > 0 || h.triggers.some((seq) => visible.get(seq)?.kind === 'finding')),
    )
    .slice(-candidates.length)
  const ranked = candidates
    .map((member) => {
      let related: WorkUpdate | undefined
      let relevance = 0
      for (const [index, { row, tokens }] of observations.entries()) {
        if (row.agent !== member.id || row.name !== member.name) continue
        let overlap = 0
        let shared = 0
        for (const term of tokens)
          if (terms.has(term)) {
            overlap++
            shared += weight(term)
          }
        if (overlap < 2) continue
        const similarity = shared / (querySize * magnitude(tokens))
        // Strong earlier matches still win. Marginal matches age out
        // smoothly across the window of public observations.
        const age = observations.length - 1 - index
        const score = similarity / (1 + age / observations.length)
        if (score >= minimumSimilarity && score >= relevance) {
          related = row
          relevance = score
        }
      }
      const expertise = [...words([member.jobTitle, ...member.expertise].join(' '))].filter((t) =>
        terms.has(t),
      ).length
      return {
        member,
        related,
        relevance,
        expertise,
        last: recent.findLastIndex((h) => h.agent === member.name),
      }
    })
    .sort((a, b) => b.relevance - a.relevance || b.expertise - a.expertise || a.last - b.last)
  const best = ranked[0]
  if (!best) return {}
  return {
    member: best.member,
    related: best.related,
    reason: best.related
      ? 'Related public update #' + best.related.seq
      : best.expertise
        ? 'Matched teammate expertise'
        : 'Open discussion',
  }
}
