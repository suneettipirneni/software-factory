import { useId, useRef } from 'react'
import {
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  FileDiff,
  GitBranch,
  History,
  RefreshCw,
  ScanSearch,
  TriangleAlert,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { Spinner } from '@/components/ui/spinner'
import type { TeamDeliveryRow as DeliveryRow } from '../../shared/teamDeliveries'
import type { HistoryState } from './deliveryHistoryFlow'
import './deliveryHistory.css'

type Props = {
  state: HistoryState
  team?: boolean
  disabled?: boolean
  revision?: string
  show: () => void
  close: () => void
  refresh: () => void
  inspect: (attempt: string) => void
  open: (attempt: string) => void
}
type Loaded = Extract<HistoryState, { rows: DeliveryRow[] }>

const outcomes = {
  creating: { label: 'Creation unconfirmed', icon: CircleDashed },
  failed: { label: 'Creation not confirmed', icon: TriangleAlert },
  created: { label: 'Staging unconfirmed', icon: CircleDashed },
  incomplete: { label: 'Inspect worktree', icon: TriangleAlert },
  staged: { label: 'Staged at delivery', icon: CheckCircle2 },
} satisfies Record<DeliveryRow['phase'], { label: string; icon: typeof CheckCircle2 }>

const checks = {
  matches: { label: 'Matches approved index', icon: CheckCircle2 },
  changed: { label: 'Changes detected', icon: FileDiff },
  unavailable: { label: 'Unavailable', icon: TriangleAlert },
} satisfies Record<Loaded['attempts'][string], { label: string; icon: typeof CheckCircle2 }>

const timestamp = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

function HistoryRow({
  row,
  state,
  revision,
  inspect,
  open,
}: Pick<Props, 'revision' | 'inspect' | 'open'> & {
  row: DeliveryRow
  state: Loaded
}) {
  const id = useId()
  const { branch, attempt } = row
  const date = new Date(row.updated)
  const { label, icon: Icon } = outcomes[row.phase]
  const current = state.attempts[attempt]
  const status = current && checks[current]
  const busy = state.phase !== 'ready'
  const pending = busy && state.active === attempt
  const mayOpen = !busy && current !== 'unavailable'
  return (
    <li>
      <article aria-labelledby={id} className="delivery-history-row">
        <div className="delivery-history-branch">
          <GitBranch aria-hidden />
          <h3 id={id}>
            <bdi dir="ltr">{branch}</bdi>
          </h3>
        </div>
        <time dateTime={date.toISOString()} title={date.toLocaleString()}>
          {timestamp.format(date)}
        </time>
        <div className="delivery-history-info">
          <span>
            {row.count} {row.count === 1 ? 'file' : 'files'}
          </span>
          <span>
            HEAD <code title={row.head}>{row.head.slice(0, 10)}</code>
          </span>
          <span>
            Revision <code title={row.revision}>{row.revision.slice(0, 10)}</code>
          </span>
          {row.revision !== revision && (
            <span className="delivery-history-earlier">Earlier revision</span>
          )}
        </div>
        <div className="delivery-history-result" data-warning={row.phase !== 'staged'}>
          <Icon aria-hidden />
          {label}
        </div>
        {'target' in row ? (
          <>
            <div
              id={id + '-status'}
              role="status"
              className="delivery-history-status"
              data-check={pending ? undefined : current}
            >
              {pending ? (
                <>
                  <Spinner aria-hidden />
                  {state.phase === 'checking' ? 'Checking status…' : 'Opening worktree…'}
                </>
              ) : status ? (
                <>
                  <status.icon aria-hidden />
                  <span>{status.label}</span>
                  {current === 'unavailable' && (
                    <span className="sr-only">Check status again to enable opening.</span>
                  )}
                </>
              ) : (
                <>
                  <CircleDashed aria-hidden /> Status not checked
                </>
              )}
            </div>
            <div className="delivery-history-actions">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                aria-label={'Check status for ' + branch}
                aria-describedby={id + '-status'}
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) inspect(attempt)
                }}
              >
                <ScanSearch aria-hidden />
                Check status
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                aria-label={'Open ' + branch}
                aria-describedby={id + '-status'}
                aria-disabled={!mayOpen}
                onClick={() => {
                  if (mayOpen) open(attempt)
                }}
              >
                <ArrowUpRight aria-hidden />
                Open
              </Button>
            </div>
          </>
        ) : (
          <p className="delivery-history-recovery">
            Check Projects &amp; worktrees for this branch before retrying.
          </p>
        )}
      </article>
    </li>
  )
}

export function DeliveryHistoryView({
  team,
  disabled,
  state,
  revision,
  show,
  close,
  refresh,
  inspect,
  open,
}: Props) {
  const heading = useRef<HTMLHeadingElement>(null)
  const canRefresh = state.phase === 'ready' || state.phase === 'failed'
  const loaded = 'rows' in state
  return (
    <Dialog
      open={state.phase !== 'closed'}
      onOpenChange={(next) => {
        if (next && state.phase === 'closed') show()
        if (!next && state.phase !== 'closed') close()
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="self-start"
          disabled={disabled && state.phase === 'closed'}
        >
          <History aria-hidden />
          {team ? 'View deliveries' : 'Delivery history'}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="delivery-history"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          heading.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle tabIndex={-1} ref={heading}>
            {team ? 'Approved deliveries' : 'Delivery history'}
          </DialogTitle>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            aria-label="Refresh delivery history"
            title="Refresh delivery history and clear status checks"
            aria-disabled={!canRefresh}
            onClick={() => {
              if (canRefresh) refresh()
            }}
          >
            <RefreshCw aria-hidden />
          </Button>
          <DialogDescription>
            {team
              ? 'Only this approved revision is shown. Check status compares the staged files and working tree.'
              : 'Compare staged files and the working tree with each approval. Open verifies the destination again.'}
          </DialogDescription>
        </DialogHeader>
        {loaded && state.error && (
          <Alert>
            <TriangleAlert aria-hidden />
            <AlertDescription>{state.error}</AlertDescription>
          </Alert>
        )}
        {state.phase === 'failed' ? (
          <Empty>
            <EmptyTitle>Couldn’t load delivery history</EmptyTitle>
            <EmptyDescription role="alert">{state.message}</EmptyDescription>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                heading.current?.focus()
                refresh()
              }}
            >
              Retry
            </Button>
          </Empty>
        ) : state.phase === 'loading' ? (
          <Empty role="status">
            <Spinner aria-hidden />
            Loading delivery history…
          </Empty>
        ) : !loaded ? null : state.rows.length === 0 ? (
          <Empty role="status">
            <EmptyTitle>No worktree deliveries yet</EmptyTitle>
            <EmptyDescription>Patch downloads do not create worktrees.</EmptyDescription>
          </Empty>
        ) : (
          <>
            <ol aria-label="Delivery attempts" tabIndex={0}>
              {state.rows.map((row) => (
                <HistoryRow
                  key={row.attempt}
                  row={row}
                  state={state}
                  revision={revision}
                  inspect={inspect}
                  open={open}
                />
              ))}
            </ol>
            <div className="delivery-history-footer">
              <span>
                {state.rows.length === 50
                  ? 'Latest 50 attempts'
                  : state.rows.length + (state.rows.length === 1 ? ' attempt' : ' attempts')}
              </span>
              <span>Refresh clears status checks.</span>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
