const page = 80
export type MessageWindow =
  { phase: 'live'; start: number } | { phase: 'history'; start: number; end: number }
type Event = { type: 'latest' | 'older' | 'newer' } | { type: 'jump'; index: number }

export function latestWindow(length: number): MessageWindow {
  return { phase: 'live', start: Math.max(0, length - page) }
}
export function moveWindow(view: MessageWindow, length: number, event: Event): MessageWindow {
  switch (event.type) {
    case 'latest':
      return latestWindow(length)
    case 'jump': {
      if (!Number.isInteger(event.index) || event.index < 0 || event.index >= length) return view
      const start = Math.max(0, event.index - 5)
      return start + page >= length
        ? latestWindow(length)
        : { phase: 'history', start, end: start + page }
    }
    case 'older':
      return view.start ? { ...view, start: Math.max(0, view.start - page) } : view
    case 'newer':
      if (view.phase === 'live') return view
      return view.end + page >= length
        ? { phase: 'live', start: view.start }
        : { ...view, end: view.end + page }
  }
}
