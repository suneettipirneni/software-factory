import { AttachRecording } from './AttachRecording'
import type { RecordingReview } from './recordingReview'
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type RefObject } from 'react'
import { Video, Square, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTrigger } from '@/components/ui/dialog'
import { Lightbox } from '@/components/ui/lightbox'
import { recordPreview, recordingTransition, maxSeconds } from './previewRecording'

function Playback({ clip, review }: { clip: Blob; review?: RecordingReview }) {
  const [open, toggle] = useState(false)
  const [url, set] = useState<string>()
  useEffect(() => {
    const url = URL.createObjectURL(clip)
    set(url)
    return () => URL.revokeObjectURL(url)
  }, [clip])
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Video />
          Review clip
        </Button>
      </DialogTrigger>
      {url && (
        <Lightbox
          afterPlayback={(pause) =>
            review && (
              <AttachRecording
                review={review}
                clip={clip}
                pause={pause}
                close={() => toggle(false)}
              />
            )
          }
          title="Preview recording"
          caption="Silent preview frames only. Check for sensitive details before saving. Closing the browser preview discards unsaved footage."
          videoLabel="Recorded browser preview"
          media={{ kind: 'video', url }}
          download={{
            name: 'factory-preview.webm',
            label: 'Save WebM · ' + Math.ceil(clip.size / 1024) + ' KB',
          }}
        />
      )}
    </Dialog>
  )
}

export function PreviewRecorder({
  screen,
  busy,
  scope,
  review,
}: {
  screen: RefObject<HTMLImageElement | null>
  busy: boolean
  scope: string
  review?: RecordingReview
}) {
  const [state, send] = useReducer(recordingTransition, { phase: 'idle' })
  const sequence = useRef(0)
  const active = useRef<ReturnType<typeof recordPreview> | null>(null)
  const id = state.phase === 'idle' ? undefined : state.id
  useLayoutEffect(() => {
    if (id === undefined) return
    function stop() {
      if (id !== undefined) send({ type: 'stop', id })
    }
    function hide() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      stop()
    }
  }, [id, scope])
  useLayoutEffect(() => {
    if (state.phase === 'finishing') active.current?.stop()
    if (state.phase !== 'recording' && state.phase !== 'finishing') {
      active.current?.dispose()
      active.current = null
    }
  }, [state.phase])
  useLayoutEffect(() => () => active.current?.dispose(), [])
  function start() {
    if (!screen.current || active.current || busy) return
    const id = ++sequence.current
    send({ type: 'start', id })
    try {
      active.current = recordPreview(screen.current, id, send)
    } catch (error) {
      send({
        type: 'fail',
        id,
        message: error instanceof Error ? error.message : 'Recording failed.',
      })
    }
  }
  if (state.phase === 'idle')
    return (
      <Button
        variant="ghost"
        size="sm"
        title={`Record preview frames only · silent · up to ${maxSeconds}s · discarded on close`}
        disabled={busy}
        onClick={start}
      >
        <Video />
        Record
      </Button>
    )
  return (
    <div className="flex items-center gap-1">
      {state.phase === 'recording' && (
        <Button
          size="sm"
          variant="secondary"
          className="tabular-nums"
          onClick={() => send({ type: 'stop', id: state.id })}
        >
          <Square className="fill-red-400 text-red-400" />
          Stop · 0:{String(state.seconds).padStart(2, '0')}
        </Button>
      )}
      {state.phase === 'finishing' && <small role="status">Finishing…</small>}
      {state.phase === 'ready' && <Playback clip={state.clip} review={review} />}
      {state.phase === 'failed' && <small role="alert">{state.message}</small>}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={state.phase === 'failed' ? 'Dismiss recording error' : 'Discard recording'}
        onClick={() => send({ type: 'discard', id: state.id })}
      >
        <X />
      </Button>
    </div>
  )
}
