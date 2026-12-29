import { useEffect, useRef, useSyncExternalStore } from 'react'
import { CircleCheck, Download, HardDrive, RefreshCw, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'
import { connected, recovery, saveStatus } from './storage'
import { monitor, useWorkspaceSignal } from './useWorkspaceHealth'
import { download, labels } from './unsavedCopy'
import { bytes } from './bytes'
import { pressure } from './healthMonitor'
import { volumePressure, type DiskUsage } from '../../shared/diskUsage'
import './workspaceStorage.css'

export function StorageWarning({ open }: { open: () => void }) {
  const signal = useWorkspaceSignal()
  const conflicts = useSyncExternalStore(recovery.subscribe, recovery.conflicts)
  if (!connected || conflicts.length || signal.tone !== 'danger') return null
  return (
    <Button
      className="save-conflict-trigger"
      size="sm"
      variant="outline"
      aria-label={signal.label}
      title={signal.label}
      onClick={open}
    >
      <TriangleAlert data-icon="inline-start" />
      <span>{signal.label}</span>
    </Button>
  )
}

function Space({ name, volume }: { name: string; volume: DiskUsage['journal'] }) {
  const reading =
    volume.phase === 'available'
      ? bytes(volume.availableBytes) + ' free of ' + bytes(volume.totalBytes)
      : volume.phase === 'memory'
        ? 'In memory'
        : 'Space unavailable'
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
      <dt className="text-muted-foreground">{name}</dt>
      <dd
        className="tabular-nums"
        data-space={volume.phase === 'memory' ? 'memory' : volumePressure(volume)}
      >
        {reading}
      </dd>
    </div>
  )
}

function WriteSummary({ confirmed }: { confirmed: boolean }) {
  const rows = useSyncExternalStore(saveStatus.subscribe, saveStatus.snapshot)
  const conflicts = useSyncExternalStore(recovery.subscribe, recovery.conflicts)
  if (!rows.length)
    return (
      confirmed && (
        <div className="flex items-center gap-1.5">
          <CircleCheck aria-hidden className="size-3.5" />
          Workspace changes saved
        </div>
      )
    )
  const failed = rows.filter((s) => s.phase === 'failed')
  return (
    <div className="grid min-w-0 gap-2">
      {rows.map((s) => {
        const conflict = saveStatus.conflicted(s.key, conflicts)
        return (
          <div key={s.key} className="grid min-w-0 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <strong>{labels[s.key]}</strong>
              {s.phase === 'saving' ? (
                <span role="status" className="flex items-center gap-1">
                  <Spinner />
                  Saving…
                </span>
              ) : conflict ? (
                <span>Review unsaved changes in the toolbar</span>
              ) : (
                <Button
                  className="ml-auto"
                  size="xs"
                  variant="outline"
                  aria-label={'Retry saving ' + labels[s.key]}
                  onClick={() => saveStatus.retry(s.key)}
                >
                  <RefreshCw data-icon="inline-start" />
                  Retry save
                </Button>
              )}
            </div>
            {s.phase === 'failed' && !conflict && (
              <span className="max-h-20 overflow-auto text-destructive wrap-anywhere">
                {s.reason}
              </span>
            )}
          </div>
        )
      })}
      {failed.length > 0 && (
        <div className="grid justify-items-start gap-1.5">
          <span id="pending-copy-hint">
            Keep this window open. The JSON copy includes private data from every unsaved
            collection.
          </span>
          <Button
            size="xs"
            variant="outline"
            aria-describedby="pending-copy-hint"
            onClick={download}
          >
            <Download data-icon="inline-start" />
            Download unsaved changes
          </Button>
        </div>
      )}
    </div>
  )
}

export function WorkspaceStorage() {
  const state = useSyncExternalStore(monitor.subscribe, monitor.snapshot)
  useEffect(() => {
    if (connected) void monitor.send('refresh')
  }, [])
  const refresh = useRef<HTMLButtonElement>(null)
  const retry = useRef<HTMLButtonElement>(null)
  const restore = useRef(false)
  useEffect(() => {
    if (!restore.current || state.phase === 'repairing') return
    restore.current = false
    if (document.activeElement === document.body) (retry.current ?? refresh.current)?.focus()
  }, [state])
  if (!connected) return null
  const pending = state.last?.journal.pending ?? 0
  const busy = state.phase === 'repairing' || state.phase === 'checking'
  const level = state.last && pressure(state.last)
  return (
    <section aria-label="Workspace storage" className="workspace-storage">
      <header className="flex flex-wrap items-center gap-2">
        <HardDrive aria-hidden className="size-4" />
        <h3 className="mr-auto text-sm font-medium">Storage</h3>
        {state.last && (
          <time
            className="text-muted-foreground"
            title={new Date(state.last.checkedAt).toLocaleString()}
          >
            {state.phase === 'failed' ? 'Last check ' : 'Checked '}
            {new Date(state.last.checkedAt).toLocaleTimeString([], {
              hour: 'numeric',
              minute: '2-digit',
            })}
          </time>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={busy}
          ref={refresh}
          aria-label="Refresh storage"
          title="Refresh storage"
          onClick={() => void monitor.send('refresh')}
        >
          {state.phase === 'checking' ? <Spinner /> : <RefreshCw />}
        </Button>
      </header>
      <WriteSummary confirmed={!pending && state.phase === 'ready'} />
      {pending > 0 && (
        <Alert>
          <TriangleAlert />
          <AlertTitle>
            {pending} unsaved {pending === 1 ? 'session outcome' : 'session outcomes'}
          </AlertTitle>
          <AlertDescription>
            <span>
              New turns are on hold. Retry saves the end of the session without running Codex again.
            </span>
            {state.phase === 'ready' && state.receipt === 'incomplete' && (
              <span role="status">
                Still pending. Check free space and write access, then retry.
              </span>
            )}
            <Button
              size="xs"
              variant="outline"
              disabled={busy}
              ref={retry}
              onClick={() => {
                restore.current = true
                void monitor.send('retry-journal')
              }}
            >
              {state.phase === 'repairing' ? (
                <>
                  <Spinner /> Retrying journal…
                </>
              ) : (
                'Retry journal'
              )}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {state.phase === 'ready' && state.receipt === 'recovered' && (
        <span role="status">Journal confirmed. No session was restarted.</span>
      )}
      {state.phase === 'failed' && (
        <span role="alert" className="wrap-anywhere">
          {state.message}
        </span>
      )}
      {state.last && (
        <dl>
          <Space name="Checkout" volume={state.last.disk.checkout} />
          <Space name="Journal" volume={state.last.disk.journal} />
        </dl>
      )}
      {(level === 'critical' || level === 'low') && (
        <div className="flex items-start gap-1.5" data-space={level}>
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            {level === 'critical'
              ? 'Under 64 MiB free. Saves may fail. Free space before starting more work.'
              : 'Under 1 GiB free. Check space before large builds or backups.'}
          </span>
        </div>
      )}
    </section>
  )
}
