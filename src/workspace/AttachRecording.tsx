import { useLayoutEffect, useReducer, useRef } from 'react'
import { ArrowUpRight, Paperclip } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { sessionCode } from '../../shared/sessionCode'
import { reviewFiles } from '../transcript/useReviewClips'
import { attachmentTransition, reviewDestinations, type RecordingReview } from './recordingReview'

export function AttachRecording({
  clip,
  review,
  pause,
  close,
}: {
  clip: Blob
  review: RecordingReview
  pause: () => number
  close: () => void
}) {
  const targets = reviewDestinations(review)
  const [state, send] = useReducer(attachmentTransition, { phase: 'idle' })
  const sequence = useRef(0)
  const active = useRef<AbortController | null>(null)
  const selected = 'key' in state ? targets.find((t) => t.key === state.key) : undefined
  const key = selected?.key
  useLayoutEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [clip],
  )
  useLayoutEffect(() => {
    if (state.phase === 'sending' && !key) {
      active.current?.abort()
      active.current = null
      send({
        type: 'fail',
        attempt: state.attempt,
        message: 'This delivery changed. Check the original review before retrying.',
      })
    }
    if (state.phase === 'saved') {
      close()
      if (selected) review.open(selected.task)
    }
  }, [state, key])
  async function attach(target: (typeof targets)[number]) {
    if (
      active.current ||
      !(state.phase === 'choosing' || (state.phase === 'failed' && target.key === state.key))
    )
      return
    const ctrl = new AbortController()
    active.current = ctrl
    const attempt = ++sequence.current
    send({ type: 'send', attempt, key: target.key })
    try {
      await reviewFiles(
        target.target,
        ctrl.signal,
        new File([clip], 'factory-preview.webm', { type: 'video/webm' }),
      )
      if (!ctrl.signal.aborted) send({ type: 'saved', attempt })
    } catch (error) {
      if (!ctrl.signal.aborted)
        send({
          type: 'fail',
          attempt,
          message:
            error instanceof TypeError
              ? 'Save unconfirmed. Retrying the same recording will reuse any saved copy.'
              : error instanceof Error
                ? error.message
                : 'Could not confirm attachment.',
        })
    } finally {
      if (active.current === ctrl) active.current = null
    }
  }
  if (!targets.length && state.phase === 'idle') return null
  return (
    <Popover
      open={state.phase !== 'idle'}
      onOpenChange={(open) => {
        if (open) {
          pause()
          send({ type: 'choose' })
        } else {
          active.current?.abort()
          active.current = null
          send({ type: 'cancel' })
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button size="sm" variant="secondary">
          <Paperclip />
          Attach to review
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-96 max-w-[90vw]">
        <strong>Attach and open review</strong>
        <p className="text-xs text-muted-foreground">
          Save a local copy to the selected delivery. Approval stays pending.
        </p>
        {state.phase === 'failed' && (
          <p className="text-xs text-destructive wrap-anywhere" role="alert">
            {state.message}
          </p>
        )}
        <div className="scroll-fade-y grid max-h-[40vh] gap-1 overflow-auto">
          {(state.phase === 'choosing' ? targets : selected ? [selected] : []).map((row) => (
            <Button
              key={row.key}
              variant="outline"
              disabled={state.phase === 'sending' || state.phase === 'saved'}
              className="h-auto min-w-0 justify-start py-2 text-left"
              onClick={() => attach(row)}
            >
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="whitespace-normal wrap-anywhere">{row.title}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {sessionCode(row.task.id)} · Cycle {row.cycle} · {row.target.repo}
                </span>
              </span>
              {state.phase === 'sending' ? (
                'Saving…'
              ) : state.phase === 'failed' ? (
                'Retry'
              ) : (
                <ArrowUpRight />
              )}
            </Button>
          ))}
        </div>
        {(!targets.length || ('key' in state && !selected)) && (
          <p role="status" className="text-xs">
            This review is no longer available.
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}
