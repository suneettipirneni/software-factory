import { InlineExcerpt } from './InlineExcerpt'
import { useReducer, useRef } from 'react'
import { ArrowUpRight, MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger, PopoverTitle } from '@/components/ui/popover'
import { previewExchange } from './exchanges'
import type { Update } from './feed'

export function ExchangePreview({
  rows,
  selected,
  quotes,
  jump,
}: {
  rows: Update[]
  selected: Update
  quotes: Map<Update, Update>
  jump: (row: Update) => void
}) {
  const [phase, dispatch] = useReducer(previewExchange, 'closed')
  const anchor = useRef<HTMLButtonElement>(null)
  return (
    <Popover
      open={phase === 'reading'}
      onOpenChange={(open) => dispatch(open ? 'open' : 'dismiss')}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          className="shrink-0 text-muted-foreground"
          aria-label={'View exchange · ' + rows.length + ' messages'}
          title="Read the full exchange"
        >
          <MessagesSquare /> {rows.length}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={10}
        aria-label="Team exchange"
        className="w-[min(26rem,calc(100vw-20px))] gap-1 p-1.5"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          anchor.current?.focus({ preventScroll: true })
          anchor.current?.scrollIntoView({ block: 'nearest' })
        }}
        onCloseAutoFocus={(event) => {
          if (phase === 'jumping') event.preventDefault()
        }}
      >
        <PopoverTitle className="flex items-center justify-between px-2 py-1 text-xs">
          Exchange<span className="font-normal text-muted-foreground">{rows.length} messages</span>
        </PopoverTitle>
        <div className="scroll-fade-y max-h-[min(50vh,calc(var(--radix-popover-content-available-height)-3rem))] overflow-y-auto overscroll-contain">
          {rows.map((row) => {
            const parent = quotes.get(row)
            return (
              <Button
                key={row.id}
                ref={selected === row ? anchor : undefined}
                variant="ghost"
                aria-current={selected === row ? 'true' : undefined}
                className="group flex h-auto w-full flex-col items-stretch gap-1 px-2 py-2 text-left whitespace-normal aria-current:bg-accent"
                onClick={() => {
                  dispatch('jump')
                  jump(row)
                }}
              >
                <span className="flex items-center gap-1.5 text-xs">
                  <strong className="truncate">{row.author}</strong>
                  {parent && (
                    <span className="truncate text-muted-foreground">to {parent.author}</span>
                  )}
                  <ArrowUpRight className="ml-auto size-3.5 text-muted-foreground" />
                </span>
                <span className="text-[13px] leading-5 font-normal whitespace-pre-wrap wrap-anywhere">
                  <InlineExcerpt text={row.body} />
                </span>
              </Button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
