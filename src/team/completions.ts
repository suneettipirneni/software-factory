export type Catalog = { profiles: string[]; channels: string[]; locations: string[] }
export type Completion = { body: string; start: number; end: number; items: string[] }
export type Menu =
  | { phase: 'closed' }
  | { phase: 'choosing'; query: Completion; index: number }
  | { phase: 'dismissed'; query: Completion }

export function completion(body: string, end: number, catalog: Catalog): Completion | undefined {
  const match = /(?:^|\s)([@#][^\s@#]*)$/u.exec(body.slice(0, end))
  if (!match || end > body.length || /[\p{L}\p{N}_-]/u.test(body.charAt(end))) return
  const [prefix, ...letters] = match[1]
  const names = prefix === '@' ? catalog.profiles : catalog.channels
  const filter = letters.join('').toLowerCase()
  const items = names.filter((name) => name.toLowerCase().startsWith(filter)).slice(0, 6)
  if (items.length)
    return { body, start: end - match[1].length, end, items: items.map((name) => prefix + name) }
}

type Event =
  | { type: 'observe'; query?: Completion }
  | { type: 'move'; step: number }
  | { type: 'dismiss' }
  | { type: 'close' }

export function menu(state: Menu, event: Event): Menu {
  if (event.type === 'close') return { phase: 'closed' }
  if (event.type === 'observe') {
    const query = event.query
    if (!query) return { phase: 'closed' }
    if (
      state.phase !== 'closed' &&
      state.query.body === query.body &&
      state.query.end === query.end &&
      state.query.items.length === query.items.length &&
      query.items.every((item, i) => state.query.items[i] === item)
    )
      return state
    return { phase: 'choosing', query, index: 0 }
  }
  if (state.phase !== 'choosing') return state
  if (event.type === 'dismiss') return { phase: 'dismissed', query: state.query }
  const size = state.query.items.length
  return { ...state, index: (state.index + event.step + size) % size }
}

// Re-evaluate the live caret and project catalog, including pointer selections
// delivered after a remote edit or profile removal.
export function accept(state: Menu, current: Completion | undefined, item: string) {
  if (
    state.phase !== 'choosing' ||
    !current ||
    menu(state, { type: 'observe', query: current }) !== state ||
    !current.items.includes(item)
  )
    return
  const { body, start, end } = current
  const value = item + (body[end] === ' ' ? '' : ' ')
  return {
    body: body.slice(0, start) + value + body.slice(end),
    start: start + item.length + 1,
    end: start + item.length + 1,
  }
}

export function richItems(body: string, catalog: Catalog) {
  const tokens = [
    ...catalog.profiles.map((name) => '@' + name),
    ...catalog.channels.map((name) => '#' + name),
    ...catalog.locations.map((path) => JSON.stringify(path)),
  ].sort((a, b) => b.length - a.length)
  const result = []
  for (let start = 0; start < body.length; start++) {
    if (start && !/\s/.test(body[start - 1])) continue
    if (!'@#"'.includes(body[start])) continue
    const token = tokens.find(
      (text) =>
        body.startsWith(text, start) && !/[\p{L}\p{N}_-]/u.test(body.charAt(start + text.length)),
    )
    if (!token) continue
    const kind = token[0] === '@' ? 'profile' : token[0] === '#' ? 'channel' : 'source'
    result.push({ start, end: start + token.length, kind })
    start += token.length - 1
  }
  return result
}
