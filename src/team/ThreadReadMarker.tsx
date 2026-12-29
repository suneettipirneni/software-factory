import { useEffect, useEffectEvent } from 'react'
import { useStickToBottomContext } from 'use-stick-to-bottom'
import type { Inbox } from './Inbox'
import { noticeKey, type Update } from './feed'

// A visit acknowledges the existing thread. A new reply should stay unread
// while the operator is reading older work or using another window.
export function ThreadReadMarker({ inbox, root }: { inbox: Inbox; root: Update }) {
  const { scrollRef, isAtBottom } = useStickToBottomContext()
  const pending = inbox.unread.filter(
    (p) => p.repo === root.repo && p.channel === root.channel && p.parent === root.id,
  )
  const key = JSON.stringify(pending.map(noticeKey))
  const acknowledge = useEffectEvent((expected: string) => {
    if (
      expected !== key ||
      !isAtBottom ||
      !document.hasFocus() ||
      document.visibilityState !== 'visible'
    )
      return
    const view = scrollRef.current
    if (
      !view ||
      !view.clientHeight ||
      view.closest('[aria-hidden="true"],[inert]') ||
      view.scrollHeight - view.scrollTop - view.clientHeight > 3
    )
      return
    inbox.mark(pending)
  })
  useEffect(() => {
    if (!isAtBottom || key === '[]') return
    const view = scrollRef.current
    if (!view) return
    let timer: number
    function schedule() {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => acknowledge(key), 450)
    }
    schedule()
    view.addEventListener('scroll', schedule)
    window.addEventListener('focus', schedule)
    document.addEventListener('visibilitychange', schedule)
    return () => {
      window.clearTimeout(timer)
      view.removeEventListener('scroll', schedule)
      window.removeEventListener('focus', schedule)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [key, isAtBottom, scrollRef])
  return null
}
