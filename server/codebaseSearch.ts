import { createHash } from 'node:crypto'
import type {
  SearchOptions,
  SearchResult,
  SourceIndex,
  Preview,
  SearchGroup,
} from '../shared/codebase.ts'

export const revision = (contents: string) => createHash('sha256').update(contents).digest('hex')
const hitLimit = 150
const maxTotal = 16 * 1024 * 1024
export async function searchSource(
  index: SourceIndex,
  options: SearchOptions,
  read: (path: string) => Promise<Preview>,
): Promise<SearchResult> {
  const pathFilter = options.path.toLowerCase()
  const files = index.files.filter((f) => f.path.toLowerCase().includes(pathFilter))
  const result: SearchResult = { groups: [], scanned: 0, candidates: files.length, reasons: [] }
  if (index.limited) result.reasons.push('Only the partial source index was searched.')
  // Literal matching preserves the original offsets even for Unicode case folding.
  const literal = options.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(literal, options.matchCase ? 'u' : 'iu')
  const deadline = performance.now() + 5000
  let total = 0,
    hits = 0,
    skipped = 0
  outer: for (const file of files) {
    if (performance.now() >= deadline) {
      result.reasons.push('Reached the 5 second scan limit.')
      break
    }
    let contents: string
    try {
      contents = (await read(file.path)).contents
    } catch {
      skipped++
      continue
    }
    total += Buffer.byteLength(contents)
    if (total > maxTotal) {
      result.reasons.push('Reached the 16 MiB scan limit.')
      break
    }
    result.scanned++
    let group: SearchGroup | undefined
    const lines = contents.split('\n')
    for (const [i, line] of lines.entries()) {
      const found = pattern.exec(line)
      if (!found) continue
      if (hits === hitLimit) {
        result.reasons.push('Showing the first 150 matching lines.')
        break outer
      }
      if (!group) {
        group = { ...file, revision: revision(contents), hits: [] }
        result.groups.push(group)
      }
      const end = found.index + found[0].length
      group.hits.push({
        line: i + 1,
        before:
          (found.index > 56 ? '…' : '') + line.slice(Math.max(0, found.index - 56), found.index),
        match: found[0],
        after: line.slice(end, end + 80).trimEnd() + (line.length > end + 80 ? '…' : ''),
      })
      hits++
    }
  }
  if (skipped)
    result.reasons.push(skipped + ' skipped (unreadable, linked, binary or over 192 KiB).')
  return result
}
