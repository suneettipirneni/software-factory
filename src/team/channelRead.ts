import type { Update } from './feed.ts'

// Activity rows keep their existing visit semantics. A channel visit alone
// cannot acknowledge off-screen conversation or a note folded into a thread.
export function needsReading(p: Update) {
  return p.reply?.type === 'note' || p.id.startsWith('discussion-')
}

// For messages larger than the scroller use the visible page as the denominator.
export function readPoint(view: DOMRectReadOnly, item: DOMRectReadOnly) {
  const top = Math.max(view.top, item.top)
  const bottom = Math.min(view.bottom, item.bottom)
  const height = Math.min(view.height, item.height)
  if (height <= 0 || bottom - top < height * 0.75) return
  return (top + bottom) / 2
}
