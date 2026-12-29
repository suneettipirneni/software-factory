import { visibleTo } from '../../shared/libraryScope.ts'
import { recordItem, type RecordItem } from '../../shared/contracts.ts'

export const reviewDays = 90
const day = 86_400_000
export type Finding = {
  target: RecordItem
  source?: RecordItem
  label: 'Duplicate' | 'Overlap' | 'Aging'
  evidence: string
}

function scope(records: RecordItem[], repo: string) {
  return records.filter((r) => r.kind === 'Knowledge' && visibleTo(r, repo))
}

// Match phrases rather than isolated words. Keep case, punctuation and flags
// intact because a single command option can reverse a recommendation.
function phrases(body: string) {
  const tokens = body.split(/\s+/)
  const runs = new Set<string>()
  for (let i = 4; i < tokens.length; i++) runs.add(tokens.slice(i - 4, i + 1).join(' '))
  return runs
}

function pair(a: RecordItem, b: RecordItem) {
  // Never copy private project text into a shared reference.
  if (!a.repo && b.repo) return { target: b, source: a }
  return { target: a, source: b }
}

export function knowledgeHealth(records: RecordItem[], repo: string, now: number) {
  const duplicates: Finding[] = []
  const overlaps: Finding[] = []
  const aging: Finding[] = []
  const exact = new Map<string, RecordItem>()
  const index = new Map<string, RecordItem[]>()
  const sizes = new Map<RecordItem, number>()
  const visible = scope(records, repo)
  for (const item of visible) {
    if (item.savedAt !== undefined && now - item.savedAt >= reviewDays * day) {
      aging.push({
        label: 'Aging',
        target: item,
        evidence: 'Last edited ' + Math.floor((now - item.savedAt) / day) + ' days ago',
      })
    }
    const text = item.body.replace(/\r\n/g, '\n').replace(/\n+$/, '')
    if (!text.trim()) continue
    const match = exact.get(text)
    if (match) {
      duplicates.push({
        ...pair(item, match),
        label: 'Duplicate',
        evidence: 'Same text after normalizing line endings',
      })
      continue
    }
    exact.set(text, item)
    // One representative per identical body, so repeated imports do not
    // multiply the same recommendation across every possible pair.
    const runs = phrases(text)
    if (runs.size < 8) continue
    sizes.set(item, runs.size)
    const counts = new Map<RecordItem, number>()
    for (const run of runs) {
      const previous = index.get(run) ?? []
      for (const other of previous) counts.set(other, (counts.get(other) || 0) + 1)
      previous.push(item)
      index.set(run, previous)
    }
    // Surface the strongest match for each note, even when hundreds of
    // documents derive from the same template.
    let best: Finding | undefined
    let strongest = 0
    for (const [other, count] of counts) {
      const coverage = count / Math.max(runs.size, sizes.get(other)!)
      if (count < 8 || coverage < 0.65 || coverage <= strongest) continue
      strongest = coverage
      best = {
        ...pair(item, other),
        label: 'Overlap',
        evidence:
          count +
          ' shared five-word phrases · ' +
          Math.floor(coverage * 100) +
          '% minimum coverage',
      }
    }
    if (best) overlaps.push(best)
  }
  aging.sort((a, b) => a.target.savedAt! - b.target.savedAt!)
  return { findings: [...duplicates, ...overlaps, ...aging], total: visible.length }
}

export function reviewKey(finding: Finding) {
  function revision(item: RecordItem) {
    return JSON.stringify([item.id, item.repo, item.savedAt, item.history?.length || 0])
  }
  const ids = [revision(finding.target)]
  if (finding.source) ids.push(revision(finding.source))
  return JSON.stringify(ids.sort())
}

export function recentlyReviewed(time: number | undefined, now: number) {
  return time !== undefined && time <= now && now - time < reviewDays * day
}

export function sameLibrary(saved: RecordItem[], displayed: RecordItem[]) {
  // A database round trip orders fields by schema, not insertion order.
  const schema = recordItem.array()
  return JSON.stringify(schema.parse(saved)) === JSON.stringify(schema.parse(displayed))
}

export function prepareRevision(
  records: RecordItem[],
  repo: string,
  review: Finding,
  body: string,
) {
  const { target, source } = review
  if (target.id === source?.id || (!target.repo && source?.repo))
    throw Error('Choose a project reference as the destination.')
  const visible = scope(records, repo)
  for (const original of [target, source]) {
    if (!original) continue
    const matches = visible.filter((r) => r.id === original.id)
    const current = matches[0]
    if (
      matches.length !== 1 ||
      current.repo !== original.repo ||
      current.name !== original.name ||
      current.body !== original.body ||
      current.savedAt !== original.savedAt ||
      (current.history?.length || 0) !== (original.history?.length || 0)
    )
      throw Error('A reference changed. Reload the library and compare again.')
  }
  if (!body.trim() || body === target.body) throw Error('Edit the draft before saving a revision.')
  if (new TextEncoder().encode(body).length > 48 * 1024)
    throw Error('Shorten the draft to 48 KB or less.')
  return { ...target, body }
}

// Keep fenced or indented examples intact. Blank lines inside code must not
// turn a snippet into a set of independently mergeable paragraphs.
export function extraParagraphs(draft: string, source: string) {
  if (/^([ \t]*(`{3,}|~{3,})|\t| {4})/m.test(source)) return draft.includes(source) ? '' : source
  const paragraphs = (body: string) =>
    body
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/)
      .filter(Boolean)
  const known = new Set(paragraphs(draft))
  return paragraphs(source)
    .filter((p) => !known.has(p))
    .join('\n\n')
}
