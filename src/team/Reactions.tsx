import { Pressable } from '@/components/ui/button'
import { CornerDownRight } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import type { Update } from './feed'

export function Reactions({ items }: { items: Update['reactions'] }) {
  const bar = useRef<HTMLDivElement>(null)
  const previous = useRef<Set<string> | undefined>(undefined)
  useLayoutEffect(() => {
    const before = previous.current
    const next = new Set<string>()
    previous.current = next
    const root = bar.current
    if (!root) return
    const animate =
      before &&
      !root.closest('[data-motion="off"]') &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const badge of root.children) {
      const key = badge.getAttribute('aria-label')!
      next.add(key)
      if (animate && !before.has(key)) {
        badge.animate(
          [
            { opacity: 0, scale: '.7', translate: '0 4px' },
            { opacity: 1, scale: '1.08', translate: '0 -1px', offset: 0.62 },
            { opacity: 1, scale: '1', translate: '0 0' },
          ],
          { duration: 330, easing: 'ease-out' },
        )
        badge.firstElementChild?.animate(
          [{ rotate: '-16deg' }, { rotate: '14deg' }, { rotate: '0deg' }],
          { duration: 390, easing: 'ease-out' },
        )
      }
    }
  })
  if (!items?.length) return null
  return (
    <div ref={bar} className="mt-1 flex flex-wrap gap-1">
      {items.map(({ agent, author, body }) => (
        <span
          key={agent ?? author}
          className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/50 px-2 py-0.5 text-xs"
          role="img"
          aria-label={author + ' reacted ' + body}
          title={author + ' reacted ' + body}
        >
          <span>{body}</span>
          <span className="truncate text-muted-foreground">{author}</span>
        </span>
      ))}
    </div>
  )
}

export function WorkContext({
  original,
  jump,
}: {
  original?: { name: string; text: string; seq: number }
  jump?: (seq: number) => void
}) {
  if (!original) return null
  if (!jump)
    return (
      <div className="truncate border-l-2 pl-2 text-xs text-muted-foreground" title={original.text}>
        <strong>{original.name}</strong> · {original.text}
      </div>
    )
  return (
    <Pressable className="quoted-note" title={original.text} onClick={() => jump(original.seq)}>
      <CornerDownRight size={12} aria-hidden />
      <span className="sr-only">Jump to message from </span>
      <strong>{original.name}</strong>
      <span className="truncate">{original.text}</span>
    </Pressable>
  )
}
