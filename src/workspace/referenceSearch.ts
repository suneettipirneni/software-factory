import type { RecordItem } from '../../shared/contracts.ts'
import { visibleTo } from '../../shared/libraryScope.ts'

type Hit = { note: RecordItem; excerpt: string; matches: string[] }
const noise = new Set(
  'a an and are as at be by can change do for from how i in into is it make of on or please should that the this to use we with would you your add fix update implement need new'.split(
    ' ',
  ),
)

// Keep offsets in the displayed text. Dotted I otherwise grows by one code
// unit when lowercased, shifting every following excerpt.
function fold(text: string) {
  return text.replaceAll('İ', 'I').toLowerCase().replaceAll('ς', 'σ').replaceAll('\\', '/')
}
function field(source: string) {
  const text = source.normalize('NFKC')
  return { text, key: fold(text) }
}
type Field = ReturnType<typeof field>
type Document = { name: Field; body: Field; originalName: string; originalBody: string }
const documents = new WeakMap<RecordItem, Document>()
function documentFor(note: RecordItem) {
  const saved = documents.get(note)
  if (saved && saved.originalBody === note.body && saved.originalName === note.name) return saved
  const doc = {
    name: field(note.name),
    body: field(note.body),
    originalName: note.name,
    originalBody: note.body,
  }
  documents.set(note, doc)
  return doc
}

const camel = /(?<=[\p{Ll}\p{N}])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/u
const ideograph = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
function terms(query: string) {
  const tokens = new Map<string, { label: string; weight: number }>()
  function add(label: string, weight: number) {
    if (label.length > 256 || tokens.size >= 32) return
    const key = fold(label)
    if (noise.has(key) || /^\d+$/.test(key) || (key.length < 2 && !ideograph.test(key))) return
    if ((tokens.get(key)?.weight || 0) < weight) tokens.set(key, { label, weight })
  }
  for (const [word] of query
    .normalize('NFKC')
    .replaceAll('\\', '/')
    .matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[._/-]+[\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu)) {
    if (word.length > 1024) continue
    const file = word.split('/').at(-1)!
    if (file !== word) add(word, 32)
    const stem = file.split('.')[0]
    if (file !== stem) add(file, 7)
    const parts = stem.split(/[-_]+/).flatMap((p) => p.split(camel))
    if (file === stem || !['index', 'main', 'test', 'config'].includes(fold(stem)))
      add(stem, parts.length > 1 ? 5 : 2)
    if (parts.length > 1) for (const part of parts) add(part, 1)
    // Bound substring scans independently of the size of a pasted brief.
    if (tokens.size >= 32) break
  }
  return tokens
}

function camelBoundary(text: string, index: number) {
  return /^(?:[\p{Ll}\p{N}]\p{Lu}|\p{Lu}\p{Lu}\p{Ll})/u.test(text.slice(index - 1, index + 2))
}

function find({ text, key }: Field, term: string) {
  const literal = ideograph.test(term)
  for (let at = key.indexOf(term); at >= 0; at = key.indexOf(term, at + 1)) {
    if (literal) return at
    const end = at + term.length
    if (at && /[\p{L}\p{N}\p{M}]/u.test(text[at - 1]) && !camelBoundary(text, at)) continue
    if (end < key.length && /[\p{L}\p{N}\p{M}]/u.test(text[end]) && !camelBoundary(text, end))
      continue
    return at
  }
  return -1
}

function excerpt(text: string, at: number) {
  let start = Math.max(0, at - 48)
  if (start && /[\uDC00-\uDFFF]/.test(text[start])) start--
  let end = Math.min(text.length, start + 174)
  if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end])) end--
  return (
    (start ? '…' : '') +
    text.slice(start, end).replace(/\s+/g, ' ').trim() +
    (end < text.length ? '…' : '')
  )
}

export function searchReferences(notes: RecordItem[], repo: string, query: string): Hit[] {
  const needles = terms(query)
  if (!needles.size) return []
  const phrase = fold(query.normalize('NFKC').trim())
  const ranked: { hit: Hit; score: number }[] = []
  for (const note of notes) {
    if (note.kind !== 'Knowledge' || !visibleTo(note, repo)) continue
    const { name, body } = documentFor(note)
    const matches: string[] = []
    let score = 0,
      anchor = 0,
      strongest = 0
    for (const [key, { label, weight }] of needles) {
      const title = find(name, key)
      const at = find(body, key)
      if (title < 0 && at < 0) continue
      matches.push(label)
      // One vote per term. Repeating a word in a long log must not beat
      // a specific path or a concise note covering several requested terms.
      score += weight * (name.key === key ? 4 : title >= 0 ? 2 : 1)
      if (at >= 0 && weight > strongest) {
        anchor = at
        strongest = weight
      }
    }
    if (matches.length > 1 && phrase.length <= 256) {
      if (name.key === phrase) score += 12
      else if (name.key.includes(phrase)) score += 6
      const phraseAt = body.key.indexOf(phrase)
      if (phraseAt >= 0) {
        anchor = phraseAt
        score += 3
      }
    }
    if (matches.length)
      ranked.push({ hit: { note, matches, excerpt: excerpt(body.text, anchor) }, score })
  }
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.hit.note.repo === repo) - Number(a.hit.note.repo === repo) ||
      (a.hit.note.id < b.hit.note.id ? -1 : a.hit.note.id > b.hit.note.id ? 1 : 0),
  )
  return ranked.map((row) => row.hit)
}
