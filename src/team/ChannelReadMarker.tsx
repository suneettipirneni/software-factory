import { useEffect, useEffectEvent } from 'react'
import { useStickToBottomContext } from 'use-stick-to-bottom'
import type { Inbox } from './Inbox'
import { noticeKey } from './feed'
import { readOnVisit } from './following'

// A rendered channel can include mirrored work from other channels. Only
// acknowledge visible chat replies here. Followed threads have their own cursor.
export function ChannelReadMarker({ inbox, channel }: { inbox: Inbox; channel: string }) {
  const { scrollRef } = useStickToBottomContext()
  const pending = readOnVisit(inbox.unread, { channel }, inbox.following).filter(
    (p) => p.repo === inbox.repo && (p.reply?.type === 'note' || p.id.startsWith('discussion-')),
  )
  const key = JSON.stringify(pending.map(noticeKey))
  const mark = useEffectEvent((expected: string, ids: Set<string>) => {
    if (expected === key) inbox.mark(pending.filter((p) => ids.has(p.id)))
  })
  useEffect(() => {
    const view = scrollRef.current
    if (!view || key === '[]') return
    const visible = new Set<HTMLElement>()
    let timer: number
    function schedule() {
      clearTimeout(timer)
      if (!view || !visible.size || document.visibilityState !== 'visible' || !document.hasFocus())
        return
      timer = window.setTimeout(() => {
        if (
          !document.hasFocus() ||
          document.visibilityState !== 'visible' ||
          view.closest('[aria-hidden="true"],[inert]')
        )
          return
        const ids = new Set<string>()
        for (const item of visible) {
          const rect = item.getBoundingClientRect()
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          )
          if (item.contains(hit) && item.dataset.chatReceipt) ids.add(item.dataset.chatReceipt)
        }
        if (ids.size) mark(key, ids)
      }, 450)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const item = entry.target as HTMLElement
          if (entry.isIntersecting && entry.intersectionRatio >= 0.75) visible.add(item)
          else visible.delete(item)
        }
        schedule()
      },
      { root: view, threshold: 0.75 },
    )
    view
      .querySelectorAll<HTMLElement>('[data-chat-receipt]')
      .forEach((item) => observer.observe(item))
    window.addEventListener('focus', schedule)
    window.addEventListener('blur', schedule)
    document.addEventListener('visibilitychange', schedule)
    document.addEventListener('focusin', schedule)
    return () => {
      observer.disconnect()
      clearTimeout(timer)
      window.removeEventListener('focus', schedule)
      window.removeEventListener('blur', schedule)
      document.removeEventListener('visibilitychange', schedule)
      document.removeEventListener('focusin', schedule)
    }
  }, [key, scrollRef])
  return null
}
