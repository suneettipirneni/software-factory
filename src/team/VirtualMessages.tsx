import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react'
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'
import { useStickToBottomContext } from 'use-stick-to-bottom'
import { ChannelReadMarker } from './ChannelReadMarker'
import type { Inbox } from './Inbox'

const estimateSize = () => 80

// Keep native document order, grid gutters and keyboard navigation. Offscreen
// intervals are represented by measured gaps, never copies of the messages.
export function VirtualMessages<T extends { id: string }>({
  rows,
  renderRow,
  focus,
  inbox,
  channel,
}: {
  rows: T[]
  renderRow: (row: T, index: number) => ReactNode
  focus?: string
  inbox?: Inbox
  channel: string
}) {
  const { scrollRef, stopScroll, scrollToBottom } = useStickToBottomContext()
  const [view, setView] = useState<HTMLElement | null>(null)
  const [active, setActive] = useState<string>()
  // The parent attaches its scroll ref after child layout effects.
  useEffect(() => {
    const node = scrollRef.current
    if (!node) return
    setView(node)
    // A trip to the top can arrive during the first resize. Release the
    // bottom lock before measuring the older rows changes the list height.
    const onScroll = () => {
      const end = node.scrollHeight - node.clientHeight
      if (end <= 0) return
      if (node.scrollTop <= 0) stopScroll()
      // Rejoin the live edge before measuring newly mounted rows. A narrower
      // viewport can make those rows much taller than their estimates.
      else if (node.scrollTop >= end) void scrollToBottom('instant')
    }
    node.addEventListener('scroll', onScroll)
    const track = () =>
      setActive(document.activeElement?.closest<HTMLElement>('[data-chat-key]')?.dataset.chatKey)
    document.addEventListener('focusin', track)
    return () => {
      node.removeEventListener('scroll', onScroll)
      document.removeEventListener('focusin', track)
    }
  }, [scrollRef, stopScroll, scrollToBottom])
  const destination = focus ? rows.findIndex((row) => row.id === focus) : -1
  const pinned = active ? rows.findIndex((row) => row.id === active) : -1
  const virtual = useVirtualizer<HTMLElement, HTMLDivElement>({
    count: rows.length,
    getScrollElement: () => view,
    estimateSize,
    getItemKey: useCallback((index: number) => rows[index].id, [rows]),
    anchorTo: 'end',
    overscan: 10,
    initialRect: { width: 900, height: 900 },
    initialOffset: () =>
      Math.max(0, (destination < 0 ? rows.length - 10 : destination - 4) * estimateSize()),
    rangeExtractor: useCallback(
      (range) => {
        const indices = defaultRangeExtractor(range)
        for (const i of [destination, pinned])
          if (i >= 0 && i < range.count && !indices.includes(i)) indices.push(i)
        return indices.sort((a, b) => a - b)
      },
      [destination, pinned],
    ),
    useFlushSync: false,
  })
  const items = virtual.getVirtualItems()
  const end = items.at(-1)?.end ?? 0
  return (
    <>
      {items.map(({ index, key, start }, i) => {
        const gap = start - (items[i - 1]?.end ?? 0)
        return (
          <Fragment key={key}>
            {gap > 0 && <div aria-hidden style={{ height: gap }} />}
            <div
              className="team-virtual-row"
              ref={virtual.measureElement}
              data-index={index}
              data-chat-key={rows[index].id}
            >
              {renderRow(rows[index], index)}
            </div>
          </Fragment>
        )
      })}
      <div aria-hidden style={{ height: Math.max(0, virtual.getTotalSize() - end) }} />
      {inbox && (
        <ChannelReadMarker
          inbox={inbox}
          channel={channel}
          range={JSON.stringify(items.map((item) => item.key))}
        />
      )}
    </>
  )
}
