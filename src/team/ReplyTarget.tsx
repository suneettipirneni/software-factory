import { InlineExcerpt } from './InlineExcerpt'
import { CornerDownRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { QuotedReply } from '../../shared/contracts'

export function ReplyTarget({
  quote,
  recipient,
  after,
  jump,
  clear,
}: {
  quote: QuotedReply
  recipient?: string
  after?: string
  jump?: () => void
  clear?: () => void
}) {
  const label =
    recipient && recipient !== quote.author
      ? recipient + ' (formerly ' + quote.author + ')'
      : quote.author
  return (
    <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      <button
        type="button"
        className="flex w-full min-w-0 items-center gap-1.5 rounded px-2 py-1 enabled:hover:bg-muted enabled:hover:text-foreground"
        disabled={!jump}
        onClick={jump}
      >
        <CornerDownRight className="size-3 shrink-0" />
        <strong className="max-w-[60%] shrink-0 truncate" title={label}>
          {after ? 'Follow up with ' + after : 'Replying to ' + label}
        </strong>
        <span className="truncate">
          <InlineExcerpt text={quote.body} />
        </span>
      </button>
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
