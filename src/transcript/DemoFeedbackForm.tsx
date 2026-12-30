import { cycleSuffix } from '../../shared/cycleLimit.ts'
import { canRepeat } from '../../shared/cycleLimit.ts'
import { useRef, useState } from 'react'
import { MessageSquarePlus, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import {
  feedbackTransition,
  timecode,
  type DemoNote,
  type FeedbackState,
  type SendDemoNote,
} from './demoFeedback'

export type FeedbackProps = Pick<DemoNote, 'goal' | 'task' | 'file'> & {
  pause: () => number
  send?: SendDemoNote
}

export function DemoFeedback({
  goal,
  task,
  file,
  pause,
  send,
  close,
}: FeedbackProps & { close: () => void }) {
  const [state, set] = useState<FeedbackState>({ phase: 'idle' })
  const current = useRef(state)
  function dispatch(event: Parameters<typeof feedbackTransition>[1]) {
    const next = feedbackTransition(current.current, event)
    if (next === current.current) return
    current.current = next
    set(next)
    return next
  }
  if (!canRepeat(goal) || goal.reviewBuilders) return null
  async function submit() {
    if (!send) return
    const next = dispatch({ type: 'send' })
    if (next?.phase !== 'sending') return
    try {
      const ok = await send({ goal, task, file, at: next.at, text: next.text })
      if (!ok) throw Error('Revision unconfirmed. Check the saved review in Goals before retrying.')
      dispatch({ type: 'confirmed' })
      close()
      toast.success('Sent to Builder · Cycle ' + (goal.cycle + 1))
    } catch (error) {
      dispatch({ type: 'failed' })
      toast.error(error instanceof Error ? error.message : 'Could not confirm the revision.')
    }
  }
  return (
    <Popover
      modal
      open={state.phase !== 'idle'}
      onOpenChange={(open) => {
        if (open) dispatch({ type: 'open', at: pause() })
        else dispatch({ type: 'cancel' })
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="secondary" size="sm" disabled={!send}>
          <MessageSquarePlus />
          Request changes
        </Button>
      </PopoverTrigger>
      {state.phase !== 'idle' && (
        <PopoverContent
          side="top"
          className="w-96 max-w-[90vw]"
          aria-label="Demo feedback"
          onInteractOutside={(event) => {
            if (state.text.trim()) event.preventDefault()
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2">
            <strong>Request changes</strong>
            <code className="text-xs text-muted-foreground">{timecode(state.at)}</code>
          </div>
          <Textarea
            autoFocus
            aria-label="Change at this moment"
            placeholder="What should change here?"
            maxLength={3000}
            className="max-h-44 min-h-24 text-sm"
            value={state.text}
            disabled={state.phase === 'sending'}
            onChange={(e) => dispatch({ type: 'edit', text: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            Cycle {goal.cycle + 1}
            {cycleSuffix(goal.budget)} ·{' '}
            {goal.write ? 'Builder can edit this checkout' : 'Read only'} · Your note becomes a
            required check.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={state.phase === 'sending'}
              onClick={() => dispatch({ type: 'cancel' })}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!send || state.phase === 'sending' || !state.text.trim()}
              onClick={submit}
            >
              <Send />
              {state.phase === 'sending' ? 'Sending…' : 'Send to Builder'}
            </Button>
          </div>
        </PopoverContent>
      )}
    </Popover>
  )
}
