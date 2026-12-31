import { useState } from 'react'
import {
  CalendarDays,
  CircleCheck,
  CircleDot,
  Columns3,
  GitBranch,
  List,
  MessageSquare,
  Milestone,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { columns, priorities, type Board, type Issue, type BoardAction } from '../../shared/board'
import { agentRole } from '../tasks/identity'
import { Portrait } from '../workspace/Crew'
import { stages } from './stages'
import { useBoard } from './useBoard'
import { sorts, type Scope, type Sort, type IssueIndex, type Summary } from './issueQuery'
import './triage.css'

export function ViewControls({
  list,
  switchView,
  scope,
  filter,
  matches,
  sort,
  order,
}: {
  list: boolean
  switchView: (v: boolean) => void
  scope: Scope
  filter: (v: Scope) => void
  matches: Issue[]
  sort: Sort
  order: (v: Sort) => void
}) {
  const closed = matches.filter((i) => i.column === 'done').length
  const counts = { all: matches.length, open: matches.length - closed, closed }
  return (
    <div className="kb-views">
      <div className="kb-switch">
        <Button
          variant={list ? 'ghost' : 'secondary'}
          size="xs"
          aria-label="Board view"
          aria-pressed={!list}
          onClick={() => switchView(false)}
        >
          <Columns3 />
          <span>Board</span>
        </Button>
        <Button
          variant={list ? 'secondary' : 'ghost'}
          size="xs"
          aria-label="List view"
          aria-pressed={list}
          onClick={() => switchView(true)}
        >
          <List />
          <span>List</span>
        </Button>
      </div>
      {(['all', 'open', 'closed'] as const).map((s) => (
        <button key={s} className="kb-scope" aria-pressed={scope === s} onClick={() => filter(s)}>
          {s}
          <span>{counts[s]}</span>
        </button>
      ))}
      <NativeSelect
        aria-label="Sort issues"
        size="sm"
        value={sort}
        onChange={(e) => order(e.target.value as Sort)}
      >
        {Object.entries(sorts).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}

export function Details({ issue, meta }: { issue: Issue; meta: Summary }) {
  const labels = issue.labels ?? []
  if (
    !labels.length &&
    !issue.due &&
    !issue.milestone &&
    !meta.total &&
    !meta.comments &&
    !meta.pending.length &&
    (!issue.resolution || issue.resolution === 'completed') &&
    !issue.parent
  )
    return null
  return (
    <span className="kb-details">
      {labels.slice(0, 3).map((name) => (
        <span className="kb-tag" key={name} title={name}>
          {name}
        </span>
      ))}
      {labels.length > 3 && <span title={labels.slice(3).join(', ')}>+{labels.length - 3}</span>}
      {issue.milestone && (
        <span title={issue.milestone}>
          <Milestone size={13} />
          <span>{issue.milestone}</span>
        </span>
      )}
      {issue.due && (
        <span
          className={
            issue.column !== 'done' && Date.parse(issue.due + 'T23:59:59') < Date.now()
              ? 'kb-urgent'
              : ''
          }
        >
          <CalendarDays size={12} /> {issue.due}
        </span>
      )}
      {issue.parent && (
        <span>
          <GitBranch size={12} /> {issue.parent}
        </span>
      )}
      {meta.total > 0 && (
        <span title="Sub-issues completed">
          <CircleCheck size={12} />
          {meta.done}/{meta.total}
        </span>
      )}
      {meta.comments > 0 && (
        <span title="Comments">
          <MessageSquare size={12} />
          {meta.comments}
        </span>
      )}
      {issue.resolution === 'duplicate' && <span>Duplicate of {issue.duplicateOf}</span>}
      {issue.resolution === 'not-planned' && <span>Not planned</span>}
      {issue.column !== 'done' && meta.pending.length > 0 && (
        <span className="kb-urgent" title={meta.pending.join(', ')}>
          Blocked by {meta.pending[0]}
          {meta.pending.length > 1 ? ' +' + (meta.pending.length - 1) : ''}
        </span>
      )}
    </span>
  )
}

type Change = Extract<BoardAction, { type: 'bulk' }>['changes']

function BulkEdit({ board, rows, clear }: { board: Board; rows: Issue[]; clear: () => void }) {
  const { submit, busy, agents } = useBoard()
  const linked = rows.some((i) => i.ticket)
  const [choice, set] = useState('')
  const actions: { title: string; options: [string, Change][] }[] = [
    { title: 'Priority', options: priorities.map((priority) => [priority, { priority }]) },
    {
      title: 'Assign to',
      options: [
        ['Unassigned', { assignee: null }],
        ...agents
          .filter((a) => !linked || agentRole(a) === 'Builder')
          .map((a): [string, Change] => [a.name, { assignee: a.id }]),
      ],
    },
    {
      title: 'Milestone',
      options: [
        ['Clear milestone', { milestone: null }],
        ...Array.from(
          new Set(board.issues.flatMap((i) => (i.milestone ? [i.milestone] : []))),
          (milestone): [string, Change] => [milestone, { milestone }],
        ),
      ],
    },
    {
      title: 'Sprint',
      options: [
        ['Remove from sprint', { sprint: null }],
        ...board.sprints
          .filter((s) => s.phase !== 'closed')
          .map((s): [string, Change] => [s.title, { sprint: s.id }]),
      ],
    },
  ]
  if (!linked)
    actions.unshift({
      title: 'Move to',
      options: columns.map((column) => [stages[column], { column }]),
    })
  const selected = actions.flatMap((a) => a.options).find(([, c]) => JSON.stringify(c) === choice)
  return (
    <div className="kb-bulk">
      <strong>{rows.length} selected</strong>
      <NativeSelect
        aria-label="Bulk edit"
        size="sm"
        disabled={busy}
        value={choice}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">Edit selected…</option>
        {actions.map((a) => (
          <optgroup key={a.title} label={a.title}>
            {a.options.map(([key, c]) => (
              <option value={JSON.stringify(c)} key={JSON.stringify(c)}>
                {key}
              </option>
            ))}
          </optgroup>
        ))}
      </NativeSelect>
      <Button
        size="xs"
        disabled={busy || !selected}
        onClick={async () => {
          if (
            selected &&
            (await submit({ type: 'bulk', ids: rows.map((i) => i.id), changes: selected[1] }))
          )
            clear()
        }}
      >
        Apply
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label="Clear selection"
        disabled={busy}
        onClick={clear}
      >
        <X />
      </Button>
    </div>
  )
}

export function TriageList({
  board,
  rows,
  index,
}: {
  board: Board
  rows: Issue[]
  index: IssueIndex
}) {
  const { busy, agents, select } = useBoard()
  const [ids, check] = useState<string[]>([])
  const selected = new Set(ids)
  return (
    <div className="kb-table">
      <div className="kb-table-head">
        <input
          type="checkbox"
          aria-label="Select all visible issues"
          disabled={busy}
          checked={ids.length === rows.length}
          ref={(node) => {
            if (node) node.indeterminate = !!ids.length && ids.length !== rows.length
          }}
          onChange={(e) => check(e.target.checked ? rows.map((i) => i.id) : [])}
        />
        {ids.length ? (
          <BulkEdit
            key={ids.join()}
            rows={rows.filter((i) => selected.has(i.id))}
            board={board}
            clear={() => check([])}
          />
        ) : (
          <span>
            {rows.length} {rows.length === 1 ? 'issue' : 'issues'}
          </span>
        )}
      </div>
      {rows.map((i) => {
        const owner = agents.find((a) => a.id === i.assignee)
        const Icon = i.column === 'done' ? CircleCheck : CircleDot
        return (
          <div className="kb-line" key={i.id} data-selected={selected.has(i.id)}>
            <input
              type="checkbox"
              aria-label={'Select ' + i.id}
              checked={selected.has(i.id)}
              disabled={busy}
              onChange={(e) =>
                check(e.target.checked ? [...ids, i.id] : ids.filter((id) => id !== i.id))
              }
            />
            <button onClick={() => select(i.id)}>
              <Icon className={i.column === 'done' ? 'kb-done' : 'kb-ready'} size={16} />
              <span className="kb-line-main">
                <strong>{i.title}</strong>
                <span className="kb-line-meta">
                  {i.id} · {i.kind} · {stages[i.column]} ·{' '}
                  <span className={'kb-' + i.priority}>{i.priority}</span>
                  {(i.blocked || i.deliveryBlock) && ' · Blocked'}
                </span>
                <Details issue={i} meta={index.get(i.id)!} />
              </span>
              <span className="kb-line-owner">
                {owner && <Portrait name={agentRole(owner)} />}
                <span>{owner?.name ?? i.assignee ?? 'Unassigned'}</span>
              </span>
            </button>
          </div>
        )
      })}
    </div>
  )
}
