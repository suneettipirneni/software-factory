import { useEffect, useEffectEvent } from 'react'
import { useStickToBottomContext } from 'use-stick-to-bottom'
import type { Inbox } from './Inbox'
import { noticeKey } from './feed'
import { needsReading, readPoint } from './channelRead'
import { readOnVisit } from './following'

// A rendered channel can include mirrored work from other channels. Only
// acknowledge visible chat replies here. Followed threads have their own cursor.
export function ChannelReadMarker({
  inbox,
  channel,
  range,
}: {
  inbox: Inbox
  channel: string
  range?: string
}) {
  const { scrollRef } = useStickToBottomContext()
  const pending = readOnVisit(inbox.unread, { channel }, inbox.following).filter(
    (p) => p.repo === inbox.repo && needsReading(p),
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
        const viewport = view.getBoundingClientRect()
        for (const item of visible) {
          const rect = item.getBoundingClientRect()
          const y = readPoint(viewport, rect)
          if (y === undefined) continue
          const hit = document.elementFromPoint(rect.left + rect.width / 2, y)
          if (item.contains(hit) && item.dataset.chatReceipt) ids.add(item.dataset.chatReceipt)
        }
        if (ids.size) mark(key, ids)
      }, 450)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const item = entry.target as HTMLElement
          if (entry.isIntersecting) visible.add(item)
          else visible.delete(item)
        }
        schedule()
      },
      { root: view, threshold: [0, 0.75] },
    )
    view
      .querySelectorAll<HTMLElement>('[data-chat-receipt]')
      .forEach((item) => observer.observe(item))
    view.addEventListener('scroll', schedule)
    const resize = new ResizeObserver(schedule)
    resize.observe(view)
    window.addEventListener('focus', schedule)
    window.addEventListener('blur', schedule)
    document.addEventListener('visibilitychange', schedule)
    document.addEventListener('focusin', schedule)
    return () => {
      observer.disconnect()
      resize.disconnect()
      view.removeEventListener('scroll', schedule)
      clearTimeout(timer)
      window.removeEventListener('focus', schedule)
      window.removeEventListener('blur', schedule)
      document.removeEventListener('visibilitychange', schedule)
      document.removeEventListener('focusin', schedule)
    }
  }, [key, scrollRef, range])
  return null
}
