import type { ThreadBrief } from '../../shared/discussionCheckpoint'
import { Popover, PopoverTrigger, PopoverContent, PopoverTitle } from '@/components/ui/popover'
import { MessagesSquare } from 'lucide-react'
import { InlineExcerpt } from './InlineExcerpt'
import { CornerDownRight, X } from 'lucide-react'
import { Button, Pressable } from '@/components/ui/button'
import type { QuotedReply } from '../../shared/contracts'

export function ReplyTarget({
  quote,
  compact,
  thread,
  recipient,
  after,
  jump,
  clear,
}: {
  thread?: ThreadBrief
  quote: QuotedReply
  compact?: boolean
  recipient?: string
  after?: string
  jump?: () => void
  clear?: () => void
}) {
  const messages =
    after && thread && thread.messages.length > 6
      ? [thread.messages[0], ...thread.messages.slice(-5)]
      : thread?.messages
  const label =
    recipient && recipient !== quote.author
      ? recipient + ' (formerly ' + quote.author + ')'
      : quote.author
  return (
    <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      <Pressable
        type="button"
        className="flex w-full min-w-0 items-center gap-1.5 rounded px-2 py-1 enabled:hover:bg-muted enabled:hover:text-foreground"
        disabled={!jump}
        onClick={jump}
      >
        <CornerDownRight className="size-3 shrink-0" />
        <strong className={compact ? 'truncate' : 'max-w-[60%] shrink-0 truncate'} title={label}>
          {after
            ? 'Follow up with ' + after
            : compact
              ? 'Continuing with ' + label
              : 'Replying to ' + label}
        </strong>
        {!compact && (
          <span className="truncate">
            <InlineExcerpt text={quote.body} />
          </span>
        )}
      </Pressable>
      {messages && (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="xs"
              aria-label="Preview reply context"
              title="Preview reply context"
            >
              <MessagesSquare />
              {messages.length}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            aria-label="Reply context"
            className="w-[min(24rem,90vw)]"
          >
            <PopoverTitle>Reply context</PopoverTitle>
            <div className="scroll-fade-y max-h-[40dvh] overflow-auto text-sm" tabIndex={0}>
              {messages.map((message) => (
                <div
                  key={message.id}
                  className="border-l-2 px-3 py-1.5 wrap-anywhere whitespace-pre-wrap"
                >
                  <strong className="block text-xs text-muted-foreground">{message.author}</strong>
                  <InlineExcerpt text={message.body} />
                </div>
              ))}
            </div>
            {after && (
              <p className="text-xs text-muted-foreground">
                {after}’s answer will be added once verified.
              </p>
            )}
          </PopoverContent>
        </Popover>
      )}
      {clear && (
        <Button
          className="ml-auto"
          variant="ghost"
          size="icon-xs"
          aria-label="Clear reply target"
          onClick={clear}
        >
          <X />
        </Button>
      )}
    </div>
  )
}
