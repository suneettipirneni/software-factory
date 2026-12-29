import { AlertTriangle, Download, GitMerge, RotateCcw, X } from 'lucide-react'
import { useEffect, useReducer, useRef, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { recovery, resolveChanges, saveStatus } from './storage'
import { labels, download } from './unsavedCopy'
import { canMerge, saveDecision, type Conflicts } from './saveDecision'
import './saveRecovery.css'

export function SaveRecoveryDialog() {
  const conflicts = useSyncExternalStore(recovery.subscribe, recovery.conflicts)
  if (!conflicts.length) return null
  return <Review conflicts={conflicts} />
}

function Review({ conflicts }: { conflicts: Conflicts }) {
  const [state, send] = useReducer(saveDecision, { phase: 'review' })
  const rows = useSyncExternalStore(saveStatus.subscribe, saveStatus.snapshot)
  const extra = rows.filter((s) => !saveStatus.conflicted(s.key, conflicts))
  const blocked = extra.length > 0
  const safe = canMerge(conflicts)
  const busy = state.phase === 'saving' || state.phase === 'reloading'
  const confirming = state.phase === 'confirm-discard'
  const cancel = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const useSaved = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    send({ type: 'updated', conflicts })
  }, [conflicts])
  useEffect(() => {
    if (state.phase === 'confirm-discard') cancel.current?.focus()
    if (state.phase === 'failed') heading.current?.focus()
    if (state.phase !== 'saving') return
    let active = true
    resolveChanges(state.conflicts, state.operation === 'merge').then(
      () => {
        if (active) send({ type: 'reloading', request: state })
      },
      (error) => {
        if (active)
          send({
            type: 'failed',
            request: state,
            message: error instanceof Error ? error.message : 'Unable to save changes.',
          })
      },
    )
    return () => {
      active = false
    }
  }, [state])

  function cancelDiscard() {
    send({ type: 'cancel' })
    requestAnimationFrame(() => useSaved.current?.focus())
  }

  return (
    <Dialog
      open={state.phase !== 'collapsed'}
      onOpenChange={(open) => send({ type: open ? 'show' : 'hide' })}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="save-conflict-trigger"
          aria-label="Review unsaved changes"
          title="Review unsaved changes"
        >
          <AlertTriangle />
          <span>Unsaved changes</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        className="save-conflict"
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          heading.current?.focus()
        }}
        onEscapeKeyDown={(event) => {
          if (confirming) {
            event.preventDefault()
            cancelDiscard()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle tabIndex={-1} ref={heading}>
            Workspace changed
          </DialogTitle>
          <DialogDescription>
            Another window or the scheduler saved changes to this checkout. Your edits are still in
            this window.
          </DialogDescription>
        </DialogHeader>
        <DialogClose asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="save-later"
            disabled={busy}
            title="Review later"
            aria-label="Review later"
          >
            <X />
          </Button>
        </DialogClose>
        <ul aria-label="Unsaved changes" tabIndex={0}>
          {conflicts.map(({ snapshot, plan }) => (
            <li key={snapshot.key}>
              {plan.phase === 'manual' ? <AlertTriangle /> : <GitMerge />}
              <div>
                <strong>{labels[snapshot.key]}</strong>
                <span>
                  {plan.phase === 'manual'
                    ? plan.reason
                    : plan.local + ' local · ' + plan.remote + ' saved elsewhere'}
                </span>
              </div>
            </li>
          ))}
        </ul>
        {blocked && (
          <Alert>
            <AlertDescription className="grid gap-2">
              Finish saving these edits before reloading.
              {extra.map((s) => (
                <div key={s.key} className="flex flex-wrap items-center justify-between gap-2">
                  {labels[s.key]}
                  {s.phase === 'saving' ? (
                    <span role="status">Saving…</span>
                  ) : (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy}
                      aria-label={'Retry saving ' + labels[s.key]}
                      onClick={() => saveStatus.retry(s.key)}
                    >
                      Retry save
                    </Button>
                  )}
                </div>
              ))}
            </AlertDescription>
          </Alert>
        )}
        <div className="save-copy">
          <Button
            size="sm"
            variant="outline"
            onClick={download}
            disabled={busy}
            aria-describedby="save-copy-hint"
          >
            <Download />
            Download local copy
          </Button>
          <span id="save-copy-hint">
            The JSON file includes private data from unsaved collections.
          </span>
        </div>
        {state.phase === 'failed' && (
          <Alert variant="destructive">
            <AlertDescription>{state.message}</AlertDescription>
          </Alert>
        )}
        <div className="save-decision">
          {busy ? (
            <p role="status">
              <Spinner aria-hidden="true" />
              {state.phase === 'saving' && state.operation === 'merge' ? 'Saving…' : 'Reloading…'}
            </p>
          ) : confirming ? (
            <>
              <p role="alert" id="discard-warning">
                Reloading discards all changes listed above. Other open drafts may also be lost.
              </p>
              <div>
                <Button size="sm" variant="ghost" ref={cancel} onClick={cancelDiscard}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={blocked}
                  aria-describedby="discard-warning"
                  onClick={() => send({ type: 'discard', conflicts })}
                >
                  Discard and reload
                </Button>
              </div>
            </>
          ) : (
            <>
              <p id="save-guidance">
                {safe
                  ? 'The edits don’t overlap. Keep both to combine them before reloading.'
                  : 'These changes can’t be combined automatically. Download a copy to reapply your edits after reloading.'}
              </p>
              <div>
                <Button
                  size="sm"
                  variant={safe ? 'ghost' : 'outline'}
                  ref={useSaved}
                  disabled={blocked}
                  aria-describedby="save-guidance"
                  onClick={() => send({ type: 'confirm-discard', conflicts })}
                >
                  <RotateCcw /> Use saved version
                </Button>
                {safe && (
                  <Button
                    size="sm"
                    disabled={blocked}
                    aria-describedby="save-guidance"
                    onClick={() => send({ type: 'merge', conflicts })}
                  >
                    <GitMerge /> Keep both and reload
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
