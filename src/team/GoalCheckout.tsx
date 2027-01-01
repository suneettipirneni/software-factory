import { useEffect, useRef, useState } from 'react'
import { GitCommitHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { request } from '../workspace/storage'
import { useProjectWork } from '../production/ProjectWork'

type Status =
  | { phase: 'ready' }
  | { phase: 'blocked'; reason: string }
  | { phase: 'missing'; reason: string; folder: string; empty?: boolean }
type Preview = { phase: 'preview'; folder: string; files: string[]; skipped: number; token: string }
type State =
  | Status
  | { phase: 'checking' }
  | { phase: 'previewing' }
  | { phase: 'preparing' }
  | Preview
  | { phase: 'saving'; preview: Preview }
  | { phase: 'failed'; reason: string }
type Action = 'inspect' | 'preview' | 'initialize' | 'cancel'

export function useGoalCheckout(key?: string) {
  const [result, setResult] = useState<{ key: string; state: State }>()
  const pending = useRef<AbortController | null>(null)
  const state: State = !key
    ? { phase: 'ready' }
    : result?.key === key
      ? result.state
      : { phase: 'checking' }
  const { run } = useProjectWork()
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    pending.current = controller
    setResult({ key, state: { phase: 'checking' } })
    void request<Status>('production/checkout', { action: 'inspect' }, controller.signal)
      .then((state) => {
        if (!controller.signal.aborted) setResult({ key, state })
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setResult({ key, state: { phase: 'failed', reason: e.message } })
      })
      .finally(() => {
        if (pending.current === controller) pending.current = null
      })
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [key])

  async function send(action: Action) {
    if (!key || pending.current) return
    let token: string | undefined
    switch (action) {
      case 'cancel':
        if (state.phase !== 'preview') return
        setResult({
          key,
          state: {
            phase: 'missing',
            folder: state.folder,
            reason:
              '“' +
              state.folder +
              '” needs a first Git commit so the team can work on a separate copy.',
          },
        })
        return
      case 'inspect':
        if (state.phase !== 'blocked' && state.phase !== 'failed') return
        setResult({ key, state: { phase: 'checking' } })
        break
      case 'preview':
        if (state.phase !== 'missing') return
        setResult({ key, state: { phase: 'previewing' } })
        break
      case 'initialize':
        if (state.phase !== 'preview') return
        token = state.token
        setResult({ key, state: { phase: 'saving', preview: state } })
    }
    const controller = new AbortController()
    pending.current = controller
    try {
      const next = await request<Status | Preview>(
        'production/checkout',
        { action, token },
        controller.signal,
      )
      if (controller.signal.aborted) return
      if (next.phase === 'ready') await run({ type: 'read' })
      if (!controller.signal.aborted) {
        setResult({ key, state: next })
        return next.phase === 'ready'
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setResult({ key, state: { phase: 'failed', reason: (error as Error).message } })
    } finally {
      if (pending.current === controller) pending.current = null
    }
  }
  const empty = state.phase === 'missing' && state.empty === true
  // The operator confirmed an isolated build in an empty folder. Recheck
  // immediately before setup. Never commit newly appeared files implicitly.
  async function prepareEmpty() {
    if (!empty || !key || pending.current) return false
    const controller = new AbortController()
    pending.current = controller
    const { signal } = controller
    setResult({ key, state: { phase: 'preparing' } })
    try {
      const preview = await request<Preview>('production/checkout', { action: 'preview' }, signal)
      if (signal.aborted) return false
      if (preview.files.length || preview.skipped) {
        setResult({ key, state: preview })
        return false
      }
      const next = await request<Status>(
        'production/checkout',
        { action: 'initialize', token: preview.token },
        signal,
      )
      if (signal.aborted) return false
      setResult({ key, state: next })
      return next.phase === 'ready'
    } catch (error) {
      if (!signal.aborted)
        setResult({ key, state: { phase: 'failed', reason: (error as Error).message } })
      return false
    } finally {
      if (pending.current === controller) pending.current = null
    }
  }
  return { state, send, empty, prepareEmpty }
}

export function GoalCheckout({
  checkout,
  decline,
  start,
}: {
  checkout: ReturnType<typeof useGoalCheckout>
  decline?: () => void
  start?: () => void
}) {
  const { state, send } = checkout
  const { openCheckouts } = useProjectWork()
  const preview =
    state.phase === 'preview' ? state : state.phase === 'saving' ? state.preview : undefined
  const saving = state.phase === 'saving' || state.phase === 'preparing'
  const retry = state.phase === 'blocked' || state.phase === 'failed'
  if (state.phase === 'preparing') return <p role="status">Setting up your project…</p>
  return (
    <>
      <div className="min-w-40 flex-1 wrap-anywhere" role="status">
        <p className="text-[13px] font-medium">
          {retry ? 'Check the project folder' : 'Set up this folder for teamwork'}
        </p>
        <p className="mt-0.5 text-muted-foreground">
          {'reason' in state
            ? state.reason
            : state.phase === 'previewing'
              ? 'Checking which files to include…'
              : saving
                ? 'Creating the first commit…'
                : 'Review the local snapshot before starting.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-1">
        {decline && (
          <Button size="sm" variant="ghost" disabled={saving} onClick={decline}>
            Not now
          </Button>
        )}
        {retry ? (
          <>
            <Button size="sm" variant="outline" onClick={openCheckouts}>
              Projects
            </Button>
            <Button size="sm" onClick={() => send('inspect')}>
              Check again
            </Button>
          </>
        ) : (
          <Button size="sm" disabled={state.phase !== 'missing'} onClick={() => send('preview')}>
            <GitCommitHorizontal />
            Review project files
          </Button>
        )}
      </div>
      <Dialog
        open={!!preview}
        onOpenChange={(open) => {
          if (!open) void send('cancel')
        }}
      >
        {preview && (
          <DialogContent
            className="max-h-[90dvh] overflow-y-auto sm:max-w-md"
            showCloseButton={!saving}
          >
            <DialogHeader className="pr-6">
              <DialogTitle>Save a starting point?</DialogTitle>
              <DialogDescription className="wrap-anywhere">
                Factory will save a local copy of these files in “{preview.folder}” using Git.
                You’ll be able to compare changes against it. Nothing is published.
              </DialogDescription>
            </DialogHeader>
            <div className="min-w-0 overflow-hidden rounded-lg border">
              <div className="bg-muted/50 px-3 py-2 text-xs font-medium">
                {preview.files.length === 0
                  ? 'Empty starting point'
                  : preview.files.length === 1
                    ? '1 file included'
                    : preview.files.length + ' files included'}
              </div>
              {preview.files.length > 0 && (
                <ul
                  tabIndex={0}
                  aria-label="Files in the starting snapshot"
                  className="max-h-[32dvh] overflow-auto border-t px-3 py-2 font-mono text-xs leading-5 wrap-anywhere"
                >
                  {preview.files.map((file) => (
                    <li key={file}>{file}</li>
                  ))}
                </ul>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Factory respects .gitignore and skips common secrets and generated folders. Check the
              list for private files before continuing.{' '}
              {start
                ? 'The team will start on your request once the folder is ready.'
                : 'You’ll still decide when work starts.'}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" disabled={saving} onClick={() => send('cancel')}>
                Cancel
              </Button>
              <Button
                disabled={saving}
                onClick={async () => {
                  if (await send('initialize')) start?.()
                }}
              >
                {saving ? 'Saving…' : start ? 'Save and start' : 'Save starting point'}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
