import { useLayoutEffect, useRef } from 'react'

// Keep one accessible text node. Fast updates interrupt the old animation
// instead of leaving a stack of outgoing labels in the layout.
export function ChangingText({ children }: { children: string | number }) {
  const node = useRef<HTMLSpanElement>(null)
  const previous = useRef(children)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = children
    const el = node.current
    if (
      !el ||
      before === children ||
      el.closest('[data-motion="off"]') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const direction =
      typeof children === 'number' && typeof before === 'number' && children < before ? -1 : 1
    const animation = el.animate(
      [
        { opacity: 0.6, transform: 'translateY(' + direction * 3 + 'px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 165, easing: 'cubic-bezier(.2,.7,.2,1)' },
    )
    return () => animation.cancel()
  }, [children])
  return (
    <span
      ref={node}
      data-slot="changing-text"
      className="inline-block min-w-0 max-w-full truncate align-bottom"
    >
      {children}
    </span>
  )
}
