import { Fragment, useLayoutEffect, useRef } from 'react'
import { ArrowUpRight, Hash, MessageSquare, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Portrait } from '../workspace/Crew'
import { MessageTime } from './MessageTime'
import type { Update } from './feed'
import './channelOverview.css'

export function ChannelOverview({
  children,
  rows,
  selected,
  visit,
  back,
}: {
  children?: React.ReactNode
  rows: Update[]
  selected: Update
  visit: (row: Update, button: HTMLElement) => void
  back: () => void
}) {
  const active = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [selected.id])
  const replies = new Map<string, Update[]>()
  for (const row of rows) {
    if (
      !row.parent ||
      row.assignment ||
      (row.author === 'Factory' && !row.reply && !row.builder && !row.delivery)
    )
      continue
    const list = replies.get(row.parent) ?? []
    list.push(row)
    replies.set(row.parent, list)
  }
  return (
    <nav aria-label="Channel overview" className="channel-overview">
      <Button
        variant="ghost"
        className="w-full justify-start"
        onClick={back}
        title="Show full channel"
      >
        <Hash />
        <strong className="truncate">{selected.channel}</strong>
        <ArrowUpRight className="ml-auto" />
      </Button>
      <div className="min-h-0 overflow-y-auto scroll-fade-y">
        {rows
          .filter(
            (row) =>
              !row.parent && !row.assignment && (row.author !== 'Factory' || row === selected),
          )
          .map((row) => {
            const current = row === selected
            const thread = replies.get(row.id) ?? []
            const last = thread.at(-1)
            return (
              <Fragment key={row.id}>
                <Button
                  ref={current ? active : undefined}
                  variant="ghost"
                  className="channel-summary"
                  aria-current={current ? 'true' : undefined}
                  title="Open thread"
                  onClick={(event) => visit(row, event.currentTarget)}
                >
                  {row.author === 'You' ? (
                    <UserRound className="size-6" />
                  ) : (
                    <Portrait name={row.author} />
                  )}
                  <span className="grid min-w-0 gap-0.5">
                    <span className="flex items-baseline gap-2">
                      <strong className="truncate">
                        <span className="sr-only">Open thread by </span>
                        {row.author}
                      </strong>
                      <MessageTime timestamp={new Date(row.created)} />
                    </span>
                    <span className="line-clamp-2 whitespace-normal wrap-anywhere text-foreground/85">
                      {row.github
                        ? row.github.repo + ' #' + row.github.number + ' · ' + row.github.title
                        : row.body}
                    </span>
                    {last && (
                      <span className="flex items-center gap-1.5 text-xs text-primary">
                        <MessageSquare className="size-3" />
                        {thread.length} {thread.length === 1 ? 'reply' : 'replies'}
                        <span className="truncate text-muted-foreground">
                          Last from {last.author}
                        </span>
                      </span>
                    )}
                  </span>
                </Button>
                {current && children}
              </Fragment>
            )
          })}
      </div>
    </nav>
  )
}
