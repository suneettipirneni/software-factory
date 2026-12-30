import { useLayoutEffect } from 'react'
import { useStickToBottomContext } from 'use-stick-to-bottom'

// A viewport resize (e.g. clearing a multiline draft) can clamp scrollTop.
// When the typing row is then replaced, use the previous geometry to tell
// that adjustment apart from a reader scrolling back through the thread.
export function FollowReplies() {
  const { scrollRef, contentRef, scrollToBottom, state } = useStickToBottomContext()
  useLayoutEffect(() => {
    const view = scrollRef.current
    const list = contentRef.current
    if (!view || !list) return
    let height = view.clientHeight
    let bottom = view.scrollHeight - view.clientHeight
    const resize = new ResizeObserver(() => {
      const previous = bottom
      const resized = height !== view.clientHeight
      height = view.clientHeight
      bottom = view.scrollHeight - view.clientHeight
      if (bottom <= previous || previous <= 0 || previous - view.scrollTop > 2) return
      if (!state.isAtBottom || resized) void scrollToBottom('instant')
    })
    resize.observe(view)
    resize.observe(list)
    return () => resize.disconnect()
  }, [scrollRef, contentRef, scrollToBottom, state])
  return null
}
