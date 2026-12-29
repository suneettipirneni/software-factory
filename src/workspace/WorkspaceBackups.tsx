import { monitor } from './useWorkspaceHealth'
import { bytes } from './bytes'
import { useEffect, useSyncExternalStore } from 'react'
import { CheckCircle2, Copy, Database, Plus, RefreshCw } from 'lucide-react'
import type { BackupReceipt, BackupStatus } from '../../shared/backups'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { copy } from '../transcript/copy'
import { connected, flushWrites, request } from './storage'
import { backupFlow, hasSpace } from './backupFlow'
import './workspaceBackups.css'

const backups = backupFlow({
  list: () => request<BackupStatus>('backups', { action: 'list' }),
  flush: flushWrites,
  write: (operation) => request<BackupReceipt>('backups', operation),
})

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
const refresh = () => backups.send({ type: 'refresh' })

export function WorkspaceBackups() {
  const health = useSyncExternalStore(monitor.subscribe, monitor.snapshot)
  const state = useSyncExternalStore(backups.subscribe, backups.snapshot)
  useEffect(() => {
    if (connected) void refresh()
  }, [])
  if (!connected) return null

  const ready = state.phase === 'ready' ? state : undefined
  const inventory = ready?.inventory
  const selected = ready?.selected
  const canCreate = inventory && hasSpace(inventory, inventory.databaseBytes)
  const canRecover = inventory && selected && hasSpace(inventory, selected.bytes)
  return (
    <section className="workspace-backups" aria-label="Local backups">
      <header>
        <h3>
          <Database />
          Local backups
        </h3>
        {inventory && (
          <>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Refresh backups"
              title="Refresh backups"
              onClick={refresh}
            >
              <RefreshCw />
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={inventory.busy || !canCreate}
              onClick={() => backups.send({ type: 'create' })}
            >
              <Plus />
              Create backup
            </Button>
          </>
        )}
      </header>
      {health.last?.journal.phase === 'pending' && state.phase !== 'memory' && (
        <Alert>
          <AlertTitle>Backups exclude unsaved session outcomes</AlertTitle>
          <AlertDescription>
            Retry the journal first to include them in a new backup.
          </AlertDescription>
        </Alert>
      )}
      {state.phase === 'memory' ? (
        <p>Backups are unavailable for an in-memory workspace.</p>
      ) : (
        <p>
          Unencrypted local SQLite journal, including prompts. Git files are excluded. Nothing is
          uploaded.
        </p>
      )}
      {inventory && (
        <>
          <div className="backup-space">
            {bytes(inventory.databaseBytes)} journal · {bytes(inventory.availableBytes)} free ·{' '}
            {bytes(inventory.reserveBytes)} reserved
          </div>
          {inventory.busy ? (
            <p role="status">Another copy is in progress. Refresh when it finishes.</p>
          ) : (
            (!canCreate || (selected && !canRecover)) && (
              <p role="status" className="backup-warning">
                Free more space for{' '}
                {canCreate
                  ? 'this recovery copy'
                  : selected && !canRecover
                    ? 'both operations'
                    : 'a backup'}
                , then refresh.
              </p>
            )
          )}
          {selected ? (
            <>
              <div className="backup-actions">
                <Select
                  value={selected.id}
                  onValueChange={(id) => backups.send({ type: 'select', id })}
                >
                  <SelectTrigger size="sm" aria-label="Backup to recover" title={selected.path}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {inventory.backups.map((file) => (
                      <SelectItem key={file.id} value={file.id} title={file.path}>
                        {date.format(file.created)} · {bytes(file.bytes)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={inventory.busy || !canRecover}
                  onClick={() => backups.send({ type: 'recover', id: selected.id })}
                >
                  Create recovery copy
                </Button>
              </div>
              <p>
                Choose from the latest 20 backups. Recovery creates a separate database. Restored
                sessions keep their transcripts and start fresh Codex threads.
              </p>
            </>
          ) : (
            <p>No backups yet.</p>
          )}
        </>
      )}
      {(state.phase === 'loading' || state.phase === 'saving' || state.phase === 'writing') && (
        <div role="status" className="flex items-center gap-2">
          <Spinner />
          {state.phase === 'loading'
            ? 'Checking backups…'
            : state.phase === 'saving'
              ? 'Saving workspace…'
              : state.request.action === 'create'
                ? 'Creating and verifying backup…'
                : 'Creating and verifying recovery copy…'}
        </div>
      )}
      {(state.phase === 'load-failed' ||
        state.phase === 'save-failed' ||
        state.phase === 'uncertain') && (
        <Alert>
          <AlertTitle>
            {state.phase === 'load-failed'
              ? 'Couldn’t load backups'
              : state.phase === 'save-failed'
                ? 'Save failed. Backup hasn’t started.'
                : state.request.action === 'create'
                  ? 'Backup unconfirmed'
                  : 'Recovery copy unconfirmed'}
          </AlertTitle>
          <AlertDescription>
            {state.message}
            {state.phase === 'uncertain' && <span>Retry reuses the original request.</span>}
            <div className="flex flex-wrap gap-2">
              <Button
                size="xs"
                variant="outline"
                onClick={
                  state.phase === 'load-failed' ? refresh : () => backups.send({ type: 'retry' })
                }
              >
                Retry
              </Button>
              {state.phase !== 'load-failed' && (
                <Button size="xs" variant="ghost" onClick={() => backups.send({ type: 'dismiss' })}>
                  Return to list
                </Button>
              )}
            </div>
          </AlertDescription>
        </Alert>
      )}
      {state.receipt && <Receipt receipt={state.receipt} />}
    </section>
  )
}

function Receipt({ receipt }: { receipt: BackupReceipt }) {
  const { file, jobs, goals, events, interrupted } = receipt
  const recovered = receipt.phase === 'recovered'
  const label = recovered ? 'Copy recovery path' : 'Copy backup path'
  return (
    <div role="status" className="backup-receipt">
      <strong>
        <CheckCircle2 />
        {recovered ? 'Recovery copy verified' : 'Backup verified'} · {bytes(file.bytes)}
      </strong>
      <span>
        {jobs} {jobs === 1 ? 'job' : 'jobs'} · {goals} {goals === 1 ? 'goal' : 'goals'} · {events}{' '}
        {events === 1 ? 'event' : 'events'}
      </span>
      {interrupted > 0 && (
        <span className="backup-warning">
          {interrupted} {interrupted === 1 ? 'turn was' : 'turns were'} running at backup time and
          will appear as interrupted on recovery.
        </span>
      )}
      <div className="backup-path">
        <code>{file.path}</code>
        <Button
          size="icon-xs"
          variant="ghost"
          title={label}
          aria-label={label}
          onClick={() => copy(file.path)}
        >
          <Copy />
        </Button>
      </div>
      {recovered && (
        <p>
          Stop the local service. Set <code>FACTORY_DB</code> to this path and restart with the same
          checkout as the workspace root.
        </p>
      )}
    </div>
  )
}
