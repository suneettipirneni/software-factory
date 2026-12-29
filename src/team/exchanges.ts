import type { Update } from './feed.ts'

// Group only verified journal links. A connected component with a cycle has
// no starting message and must not be presented as an ordered conversation.
export function exchanges(quotes: Map<Update, Update>) {
  const children = new Map<Update, Update[]>()
  for (const [reply, parent] of quotes) {
    const rows = children.get(parent) ?? []
    rows.push(reply)
    children.set(parent, rows)
  }
  const groups = new Map<Update, Update[]>()
  for (const root of children.keys()) {
    if (quotes.has(root)) continue
    const rows = [root]
    for (const row of rows) {
      for (const reply of children.get(row) ?? []) rows.push(reply)
    }
    rows.sort((a, b) => a.created - b.created)
    for (const row of rows) groups.set(row, rows)
  }
  return groups
}

type Preview = 'closed' | 'reading' | 'jumping'
export function previewExchange(state: Preview, event: 'open' | 'dismiss' | 'jump'): Preview {
  if (event === 'open') return 'reading'
  if (event === 'dismiss') return 'closed'
  return state === 'reading' ? 'jumping' : state
}
