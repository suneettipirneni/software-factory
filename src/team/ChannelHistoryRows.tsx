import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useStickToBottomContext } from 'use-stick-to-bottom'
import { Button } from '@/components/ui/button'
import { ChannelReadMarker } from './ChannelReadMarker'
import { historyPage, openHistory, pageStart } from './historyPage'
import type { Inbox } from './Inbox'

// Anchor to a message rather than a count. Appends must not evict the
// oldest row while someone is reading it or using its keyboard controls.
export function ChannelHistoryRows<T extends { id: string }>({
  rows,
  renderRow,
  inbox,
  channel,
}: {
  rows: T[]
  renderRow: (row: T, index: number) => ReactNode
  inbox: Inbox
  channel: string
}) {
  const { scrollRef, contentRef, isAtBottom, stopScroll } = useStickToBottomContext()
  const [page, setPage] = useState(() => openHistory(rows))
  const start = pageStart(rows, page)
  const earlier = useRef<HTMLButtonElement>(null)
  const anchor = useRef<{ node: Element; top: number; focus: boolean } | null>(null)

  function reveal(focus: boolean) {
    const node = earlier.current?.nextElementSibling
    if (!start || !node || anchor.current) return
    anchor.current = { node, top: node.getBoundingClientRect().top, focus }
    stopScroll()
    setPage(historyPage(rows, page, start, 'reveal'))
  }
  useLayoutEffect(() => {
    const following = isAtBottom && !contentRef.current?.contains(document.activeElement)
    const next = historyPage(rows, page, start, following ? 'follow' : 'reconcile')
    if (next !== page) setPage(next)
  }, [isAtBottom, contentRef, rows, start, page])
  useLayoutEffect(() => {
    const previous = anchor.current
    if (!previous || !scrollRef.current) return
    anchor.current = null
    if (previous.focus) {
      const firstRow = earlier.current?.nextElementSibling ?? contentRef.current?.firstElementChild
      if (firstRow instanceof HTMLElement) {
        if (firstRow.tabIndex < 0) firstRow.tabIndex = -1
        firstRow.focus({ preventScroll: true })
        firstRow.scrollIntoView({ block: 'start' })
      }
    } else if (previous.node.isConnected) {
      scrollRef.current.scrollTop += previous.node.getBoundingClientRect().top - previous.top
    }
  }, [page, contentRef, scrollRef])

  const scrollEarlier = useEffectEvent(() => reveal(false))
  useEffect(() => {
    const view = scrollRef.current
    if (!view || !start) return
    let previous = view.scrollTop
    const scroll = () => {
      const top = view.scrollTop
      if (top < previous && top < 200 && document.activeElement !== earlier.current) scrollEarlier()
      previous = top
    }
    view.addEventListener('scroll', scroll)
    return () => view.removeEventListener('scroll', scroll)
  }, [start, scrollRef])

  return (
    <>
      {start > 0 && (
        <Button ref={earlier} variant="ghost" size="sm" onClick={() => reveal(true)}>
          Show earlier messages
        </Button>
      )}
      {rows.slice(start).map((row, offset) => renderRow(row, start + offset))}
      <ChannelReadMarker key={rows[start]?.id} inbox={inbox} channel={channel} />
    </>
  )
}
