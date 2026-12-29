import { ListChecks } from 'lucide-react'
import { useReducer } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import type { useGoals } from '../goals/useGoals'
import { promotionMenu, type PromotionOffer } from './promotion.ts'

export function PromoteGuide({
  offer,
  control,
}: {
  offer: PromotionOffer
  control: ReturnType<typeof useGoals>
}) {
  const [phase, dispatch] = useReducer(promotionMenu, 'closed')
  async function confirm() {
    if (control.busy || phase !== 'confirm') return
    dispatch('send')
    const ok = await control.load(offer.request)
    dispatch(ok ? 'saved' : 'failed')
  }
  return (
    <Popover
      open={phase === 'confirm' || phase === 'sending' || phase === 'failed'}
      onOpenChange={(value) => dispatch(value ? 'open' : 'close')}
    >
      <PopoverTrigger asChild>
        <Button
          size="xs"
          variant="ghost"
          disabled={control.busy}
          className="mt-1 text-muted-foreground"
        >
          <ListChecks />
          Make required
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={10}
        aria-label="Make guidance required"
        className="w-[min(23rem,calc(100vw-20px))] gap-3 p-3"
      >
        <PopoverTitle>Require evidence for this guidance?</PopoverTitle>
        <p className="scroll-fade-y max-h-36 overflow-auto border-l-2 border-primary/60 pl-2 text-sm whitespace-pre-wrap wrap-anywhere">
          {offer.request.guidance}
        </p>
        <p className="text-xs text-muted-foreground wrap-anywhere">
          {offer.title} · {offer.remaining} of 4 Team checks left.{' '}
          {offer.review
            ? 'The current review cannot cover this check. Another cycle will be needed.'
            : 'The next Reviewer must verify it before delivery.'}
        </p>
        {phase === 'failed' && (
          <p role="alert" className="text-xs text-destructive">
            Check unconfirmed. Close and inspect the thread before trying again.
          </p>
        )}
        <div className="flex justify-end gap-1">
          <Button
            size="sm"
            variant="ghost"
            disabled={phase === 'sending'}
            onClick={() => dispatch('close')}
          >
            {phase === 'failed' ? 'Close' : 'Cancel'}
          </Button>
          <Button size="sm" disabled={phase !== 'confirm' || control.busy} onClick={confirm}>
            {phase === 'sending' ? 'Saving…' : 'Require evidence'}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
