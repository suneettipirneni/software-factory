import { InlineExcerpt } from './InlineExcerpt'
import { CornerDownRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { QuotedReply } from '../../shared/contracts'

export function ReplyTarget({
  quote,
  jump,
  clear,
}: {
  quote: QuotedReply
  jump?: () => void
  clear?: () => void
}) {
  return (
    <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      <button
        type="button"
        className="flex w-full min-w-0 items-center gap-1.5 rounded px-2 py-1 enabled:hover:bg-muted enabled:hover:text-foreground"
        disabled={!jump}
        onClick={jump}
      >
        <CornerDownRight className="size-3 shrink-0" />
        <strong className="max-w-[40%] shrink-0 truncate">Replying to {quote.author}</strong>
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
