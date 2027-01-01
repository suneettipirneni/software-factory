import { MessageTime } from './MessageTime'
import { useReducer } from 'react'
import { ArrowUpRight, CheckCheck, MailOpen, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { previewExchange } from './exchanges'
import { InlineExcerpt } from './InlineExcerpt'
import { noticeKey, type Update } from './feed'
import type { Inbox } from './Inbox'

export function UnreadMenu({
  inbox,
  channel,
  open,
}: {
  inbox: Inbox
  channel: string
  open: (post: Update) => void
}) {
  const [phase, dispatch] = useReducer(previewExchange, 'closed')
  const unread = inbox.channelUnread.get(channel) ?? []
  const count = unread.length
  const messages = phase === 'reading' ? unread.toReversed() : []
  return (
    <Popover
      modal
      open={phase === 'reading'}
      onOpenChange={(value) => dispatch(value ? 'open' : 'dismiss')}
    >
      <PopoverTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          title="Unread messages"
          aria-label={'Unread messages · ' + count}
        >
          {count ? <Mail className="text-primary" /> : <MailOpen />}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Unread messages"
        collisionPadding={10}
        className="w-[min(24rem,calc(100vw-20px))] gap-1 p-1.5"
        onOpenAutoFocus={(event) => {
          const first = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(
            '[data-unread-item]',
          )
          if (first) {
            event.preventDefault()
            first.focus({ preventScroll: true })
          }
        }}
        onCloseAutoFocus={(event) => {
          if (phase === 'jumping') event.preventDefault()
        }}
      >
        <div className="flex items-center justify-between gap-2 px-2 py-1">
          <PopoverTitle>Unread · {count}</PopoverTitle>
          {count > 0 && (
            <Button size="xs" variant="ghost" onClick={() => inbox.mark(messages)}>
              <CheckCheck /> {channel.startsWith('@') ? 'Mark chat read' : 'Mark channel read'}
            </Button>
          )}
        </div>
        {!count && (
          <p className="px-2 pb-2 text-sm text-muted-foreground">You’re caught up here.</p>
        )}
        <div className="scroll-fade-y max-h-[min(55vh,calc(var(--radix-popover-content-available-height)-3.5rem))] overflow-y-auto overscroll-contain">
          {messages.map((p) => (
            <Button
              key={noticeKey(p)}
              data-unread-item=""
              size="sm"
              variant="ghost"
              className="flex h-auto w-full flex-col items-stretch gap-1 px-2 py-2 text-left whitespace-normal"
              onClick={() => {
                dispatch('jump')
                open(p)
              }}
            >
              <span className="flex items-center gap-2 text-xs">
                <strong className="truncate">{p.author}</strong>
                <span className="text-muted-foreground capitalize">
                  {p.reply?.type === 'note' ? p.reply.update.kind : p.parent ? 'Reply' : 'Message'}
                </span>
                <span className="ml-auto shrink-0 text-muted-foreground">
                  <MessageTime timestamp={new Date(p.created)} />
                </span>
                <ArrowUpRight className="size-3.5 shrink-0" />
              </span>
              <span className="line-clamp-2 font-normal wrap-anywhere">
                <InlineExcerpt text={p.body} />
              </span>
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
