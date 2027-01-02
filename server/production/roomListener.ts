import type { ChannelRead, WorkUpdate } from '../../shared/production/contracts.ts'
import type { Crew, Specialist } from '../../shared/production/staffing.ts'
import { words } from './roomHistory.ts'

// One public reader per unaddressed burst. Only a public finding or handoff
// can establish ownership. Otherwise prefer relevant skills, then give a
// different perspective a turn before asking the same manager again.
export function roomListener(
  crew: Crew,
  source: WorkUpdate | undefined,
  visible: Map<number, WorkUpdate>,
  history: ChannelRead[],
) {
  const qa = crew.reviewers.some((r) => r.id === source?.agent)
  const candidates = [
    qa ? crew.quality : crew.lead,
    crew.delivery,
    ...crew.builders,
    crew.lead,
    crew.quality,
  ].filter((m, i, all): m is Specialist => !!m && m.id !== source?.agent && all.indexOf(m) === i)
  if (!source) return { member: candidates[0] }
  const prior = [...visible.values()]
    .filter(
      (r) => r.seq < source.seq && r.to !== 'You' && (r.kind === 'finding' || r.kind === 'handoff'),
    )
    .slice(-64)
  const terms = words(source.text)
  // Function words in short observations otherwise look like strong links
  // early in a room, before the channel has accumulated enough history.
  for (const term of [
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
  ])
    terms.delete(term)
  const counts = new Map<string, number>()
  const observations = prior.map((row) => {
    const tokens = words(row.text)
    for (const token of tokens) counts.set(token, 1 + (counts.get(token) ?? 0))
    return { row, tokens }
  })
  const recent = history
    .filter(
      (h) =>
        h.outcome !== 'cancelled' &&
        h.outcome !== 'failed' &&
        h.outcome !== 'stale' &&
        h.triggers.some((seq) => visible.get(seq)?.kind === 'finding'),
    )
    .slice(-candidates.length)
  const ranked = candidates
    .map((member) => {
      let related: WorkUpdate | undefined
      let relevance = 0
      for (const { row, tokens } of observations) {
        if (row.agent !== member.id || row.name !== member.name) continue
        let overlap = 0,
          weight = 0
        for (const token of tokens)
          if (terms.has(token) && token.length >= 4) {
            overlap++
            weight += Math.log((prior.length + 1) / counts.get(token)!)
          }
        const score = weight / Math.sqrt(Math.max(1, tokens.size * terms.size))
        if (overlap >= 2 && score > 0 && score >= relevance) {
          related = row
          relevance = score
        }
      }
      const expertise = [...words(member.expertise.join(' '))].some((t) => terms.has(t))
      return {
        member,
        related,
        relevance,
        expertise,
        last: recent.findLastIndex((h) => h.agent === member.name),
      }
    })
    .sort(
      (a, b) =>
        b.relevance - a.relevance || Number(b.expertise) - Number(a.expertise) || a.last - b.last,
    )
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
