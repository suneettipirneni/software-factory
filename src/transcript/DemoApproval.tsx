import { correctionFor } from './demoFeedback'
import { DemoFeedback, type FeedbackProps } from './DemoFeedbackForm'
import { Check, ListChecks } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { ReviewSignoff } from '../tasks/types'
import type { Approval } from './reviewDesk'

export function DemoApproval({
  feedback,
  close,
  title,
  signoff,
  save,
  submit,
}: {
  feedback: FeedbackProps
  close: () => void
  title: string
  signoff: ReviewSignoff
  save: Approval
  submit: () => void
}) {
  const corrections = signoff.acceptance.map((check, i) =>
    correctionFor(feedback.goal, i, check.text),
  )
  const latest = corrections.findLast(Boolean)
  const saving = save.phase === 'saving' || save.phase === 'confirmed'
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {save.phase === 'rejected' && (
        <span role="alert" className="text-xs text-destructive">
          {save.message}
        </span>
      )}
      {latest && (
        <div className="max-w-sm min-w-0 border-l-2 border-primary/60 pl-2 text-xs">
          <div className="text-muted-foreground">Last requested change</div>
          <div className="line-clamp-2 wrap-anywhere">{latest.text}</div>
        </div>
      )}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="secondary" size="sm">
            <ListChecks />
            {signoff.acceptance.length} {signoff.acceptance.length === 1 ? 'check' : 'checks'}{' '}
            passed
          </Button>
        </PopoverTrigger>
        <PopoverContent side="top" align="end" className="w-80 max-w-[90vw]">
          <strong className="wrap-anywhere text-sm">{title}</strong>
          <ul className="scroll-fade-y grid max-h-52 gap-2 overflow-auto text-xs">
            {signoff.acceptance.map((check, i) => (
              <li key={i} className="flex gap-2 wrap-anywhere">
                <Check className="size-3.5 shrink-0 text-emerald-400" />
                <div>
                  {check.text}
                  <div className="mt-1 whitespace-pre-wrap text-muted-foreground empty:hidden">
                    {corrections[i]?.text}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <span className="text-xs text-muted-foreground">
            Approve only if the demo verifies these checks.
          </span>
        </PopoverContent>
      </Popover>
      <DemoFeedback {...feedback} close={close} send={saving ? undefined : feedback.send} />
      <Button size="sm" disabled={saving} onClick={submit}>
        <Check />
        {saving ? 'Saving…' : 'Verify demo & approve locally'}
      </Button>
    </div>
  )
}
