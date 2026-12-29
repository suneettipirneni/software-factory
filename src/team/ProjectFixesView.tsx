import { useId, useRef, useState } from 'react'
import {
  ArrowUpRight,
  CircleAlert,
  CircleHelp,
  GitBranch,
  MessagesSquare,
  RefreshCw,
  Search,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Spinner } from '@/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { filterRepairs, inboxGroup, type RepairInboxRow } from '../../shared/repairInbox'
import { canOpen } from './fixList'
import { DeliverySummary, presentation } from './RepairProgressView'
import './projectFixes.css'

type Props = {
  rows: RepairInboxRow[]
  phase: 'loading' | 'refreshing' | 'loadingMore' | 'ready' | 'failed'
  more: boolean
  refresh: () => void
  loadMore: () => void
  thread: (row: RepairInboxRow) => void
  open: (row: RepairInboxRow) => void
  opening?: string
  error?: string
}

type Group = 'All' | ReturnType<typeof inboxGroup>
const groups: Group[] = ['All', 'Needs you', 'Running', 'Drafts', 'History']
const handoffs = {
  creating: { label: 'Creation unconfirmed', icon: CircleHelp, tone: 'attention' },
  created: { label: 'Draft unconfirmed', icon: CircleHelp, tone: 'attention' },
  failed: { label: 'Creation failed', icon: CircleAlert, tone: 'attention' },
}

function details({ receipt, progress, channel }: RepairInboxRow) {
  if (!progress) {
    if (channel && receipt.phase === 'created') return 'Recover the draft in its thread.'
    return ''
  }
  const {
    phase,
    cycle,
    role,
    checks,
    verified,
    unresolved,
    completed,
    turns,
    included,
    acknowledged,
  } = progress
  const info: string[] = []
  const active =
    phase !== 'review' && phase !== 'approved' && phase !== 'stopped' && phase !== 'exhausted'
  if (active && role && phase !== 'approval') info.push(role)
  if (cycle !== undefined) info.push('Cycle ' + cycle)
  if (active && turns !== undefined && completed !== undefined)
    info.push(completed + '/' + turns + ' turns')
  if (checks)
    info.push(
      (verified === undefined ? '' : verified + '/') +
        checks +
        (checks === 1 ? ' check' : ' checks') +
        (verified === undefined ? '' : ' verified'),
    )
  if (unresolved !== undefined)
    info.push(unresolved + (unresolved === 1 ? ' open thread' : ' open threads'))
  if (included !== undefined) info.push(included + (included === 1 ? ' new file' : ' new files'))
  if (acknowledged) info.push('Exclusions acknowledged')
  return info.join(' · ')
}

function FixRow({
  row,
  thread,
  open,
  opening,
  locked,
}: Pick<Props, 'thread' | 'open' | 'opening'> & {
  row: RepairInboxRow
  locked: boolean
}) {
  const title = useId()
  const { receipt, channel, progress } = row
  const {
    label,
    icon: Icon,
    tone,
  } = receipt.phase === 'ready'
    ? presentation[progress?.phase ?? 'unavailable']
    : handoffs[receipt.phase]
  const info = details(row)
  const pending = opening === receipt.id
  return (
    <li>
      <article className="project-fix" aria-labelledby={title} data-tone={tone}>
        <h3 id={title}>{receipt.title}</h3>
        <div className="project-fix-phase">
          <Icon aria-hidden />
          {label}
        </div>
        <div className="project-fix-source">
          <code>
            <GitBranch aria-hidden />
            <bdi>{receipt.branch}</bdi>
          </code>
          {channel ? <span>#{channel}</span> : <span>Thread unavailable</span>}
          {progress?.revision && (
            <code title={progress.revision}>Snapshot {progress.revision.slice(0, 10)}</code>
          )}
        </div>
        <div className="project-fix-details">
          {info && <p>{info}</p>}
          {channel && progress && (
            <DeliverySummary receipt={receipt} progress={progress} disabled={!!opening} />
          )}
        </div>
        {channel && (
          <div className="project-fix-actions">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-disabled={locked}
              aria-describedby={title}
              onClick={() => {
                if (!locked) thread(row)
              }}
            >
              <MessagesSquare aria-hidden /> View thread
            </Button>
            {canOpen(row) && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-disabled={locked}
                aria-busy={pending}
                aria-describedby={title}
                onClick={() => {
                  if (!locked) open(row)
                }}
              >
                {pending ? (
                  <Spinner aria-hidden className="motion-reduce:animate-none" />
                ) : (
                  <ArrowUpRight aria-hidden />
                )}
                Open fix
              </Button>
            )}
          </div>
        )}
      </article>
    </li>
  )
}

export function ProjectFixesView({
  rows,
  phase,
  more,
  refresh,
  loadMore,
  thread,
  open,
  opening,
  error,
}: Props) {
  const [query, search] = useState('')
  const [group, choose] = useState<Group>('All')
  const results = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const retry = useRef<HTMLButtonElement>(null)
  const locked = phase !== 'ready' || !!opening
  const unavailable = phase === 'loading' || phase === 'failed'
  const visible = unavailable ? [] : rows
  const project = visible[0]?.receipt.project
  const matches = filterRepairs(visible, 'All', query)
  const filtered = group === 'All' ? matches : matches.filter((row) => inboxGroup(row) === group)
  const partial = !unavailable && (more || phase === 'loadingMore')
  const filtering = !!query.trim() || group !== 'All'
  const canRefresh = !opening && (phase === 'ready' || phase === 'failed')

  function resultStatus() {
    if (phase === 'refreshing') return 'Refreshing fixes…'
    if (phase === 'loadingMore') return 'Loading more fixes…'
    if (opening) return 'Opening fix…'
    const count = filtered.length
    const total = visible.length
    if (partial) {
      const scope = 'Filters cover ' + total + ' loaded fixes'
      return filtering ? count + ' shown · ' + scope : scope
    }
    if (total === 1) return count ? '1 fix' : 'No matches · 1 fix'
    return count < total ? count + ' of ' + total + ' fixes' : total + ' fixes'
  }

  function resetPosition() {
    if (results.current) results.current.scrollTop = 0
  }

  return (
    <div className="project-fixes-body" data-paged={visible.length >= 6}>
      <div className="project-fixes-heading">
        <span aria-hidden>Project fixes</span>
        {project && (
          <bdi title={project} dir="rtl">
            <bdi dir="ltr">{project}</bdi>
          </bdi>
        )}
        <Button
          ref={retry}
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Refresh project fixes"
          title="Refresh project fixes"
          aria-disabled={!canRefresh}
          onClick={() => {
            if (canRefresh) refresh()
          }}
        >
          <RefreshCw
            aria-hidden
            className={phase === 'refreshing' ? 'motion-safe:animate-spin' : undefined}
          />
        </Button>
      </div>
      <div className="project-fixes-filters">
        <InputGroup>
          <InputGroupAddon>
            <Search aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            ref={input}
            value={query}
            aria-label="Search project fixes"
            placeholder="Title, branch, #channel, SHA…"
            onChange={(event) => {
              search(event.target.value)
              resetPosition()
            }}
          />
        </InputGroup>
        <ToggleGroup
          type="single"
          size="sm"
          role="radiogroup"
          aria-label="Filter project fixes"
          value={group}
          onValueChange={(value) => {
            const next = groups.find((name) => name === value)
            if (next) {
              choose(next)
              resetPosition()
            }
          }}
        >
          {groups.map((name) => (
            <ToggleGroupItem key={name} value={name}>
              {name}
              {!unavailable && (
                <span aria-hidden>
                  {name === 'All'
                    ? matches.length
                    : matches.filter((row) => inboxGroup(row) === name).length}
                </span>
              )}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {error && !unavailable && (
        <div className="project-fixes-error" role="alert">
          {error}
        </div>
      )}
      <div
        className="project-fixes-results"
        role="region"
        aria-label="Fix results"
        tabIndex={0}
        ref={results}
      >
        {phase === 'failed' ? (
          <Empty>
            <EmptyTitle role="alert">Couldn’t load project fixes</EmptyTitle>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                if (!canRefresh) return
                retry.current?.focus()
                refresh()
              }}
            >
              Retry
            </Button>
          </Empty>
        ) : phase === 'loading' ? (
          <Empty role="status">
            <Spinner aria-hidden />
            Loading project fixes…
          </Empty>
        ) : filtered.length ? (
          <ul>
            {filtered.map((row) => (
              <FixRow
                key={row.receipt.id}
                row={row}
                thread={thread}
                open={open}
                opening={opening}
                locked={locked}
              />
            ))}
          </ul>
        ) : (
          <Empty>
            <EmptyTitle>{filtering ? 'No matching fixes' : 'No project fixes yet'}</EmptyTitle>
            <EmptyDescription>
              {partial
                ? 'More fixes are available. Load the next page to search them.'
                : filtering
                  ? 'Try a different search or filter.'
                  : 'Prepare an isolated fix from a branch review thread.'}
            </EmptyDescription>
            {filtering && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  choose('All')
                  search('')
                  input.current?.focus()
                }}
              >
                Clear filters
              </Button>
            )}
          </Empty>
        )}
      </div>
      {!unavailable && (
        <div className="project-fixes-footer">
          <span role="status">{resultStatus()}</span>
          {(partial || visible.length > 12) && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              aria-disabled={partial && locked}
              onClick={() => {
                if (!partial) input.current?.focus()
                else if (!locked) loadMore()
              }}
            >
              {phase === 'loadingMore' && (
                <Spinner aria-hidden className="motion-reduce:animate-none" />
              )}
              {partial ? 'Load next 12' : 'Back to search'}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
