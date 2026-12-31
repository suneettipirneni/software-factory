import { useState } from 'react'
import {
  AlertOctagon,
  Bookmark,
  Bug,
  ChartNoAxesColumn,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CirclePlay,
  CircleSlash,
  Columns3,
  Layers,
  Link2,
  ListFilter,
  Plus,
  RefreshCw,
  Search,
  SquareCheck,
  UserRound,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Popover, PopoverContent, PopoverTrigger, PopoverTitle } from '@/components/ui/popover'
import { Details, TriageList, ViewControls } from './TriageList'
import {
  all,
  indexIssues,
  searchIssues,
  type Scope,
  type Sort,
  type Filters,
  type Summary,
} from './issueQuery'
import { priorities, columns, type Board, type Issue, type Column } from '../../shared/board'
import { agentRole } from '../tasks/identity'
import { Portrait } from '../workspace/Crew'
import { useBoard } from './useBoard'
import { IssueDialog } from './IssueDialog'
import { Planning } from './Planning'
import { stages } from './stages'
import './board.css'

const symbols = {
  backlog: CircleDashed,
  ready: Circle,
  doing: CirclePlay,
  review: CircleDot,
  done: CircleCheck,
}
const types = { task: SquareCheck, story: Bookmark, bug: Bug }
type Panel =
  { mode: 'idle' } | { mode: 'planning' } | { mode: 'create'; column: Column; parent?: Issue }
function Toolbar({
  board,
  filters,
  change,
  open,
}: {
  board: Board
  filters: Filters
  change: (value: Filters) => void
  open: (panel: Panel) => void
}) {
  const { agents } = useBoard()
  const { query, ...rest } = filters
  const count = Object.values(rest).filter(Boolean).length
  const active = board.sprints.find((s) => s.phase === 'active')
  const names = [
    board.epics.find((e) => e.id === filters.epic)?.title,
    board.sprints.find((s) => s.id === filters.sprint)?.title,
    agents.find((a) => a.id === filters.assignee)?.name,
    filters.label,
    filters.priority,
    filters.milestone,
    filters.blocked && 'Blocked',
  ].filter(Boolean)
  return (
    <>
      <div className="kb-tools">
        <label className="kb-search">
          <Search size={15} />
          <input
            type="search"
            aria-label="Search issues"
            placeholder="Search"
            value={query}
            onChange={(e) => change({ ...filters, query: e.target.value })}
          />
        </label>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              size="sm"
              variant={count ? 'secondary' : 'ghost'}
              aria-label={count ? 'Filters ' + count : 'Filters'}
            >
              <ListFilter />
              <span className="kb-caption">Filters</span>
              {count || null}
            </Button>
          </PopoverTrigger>
          <PopoverContent collisionPadding={10} className="kb-filter" aria-label="Issue filters">
            <PopoverTitle>Filter issues</PopoverTitle>
            <label>
              Epic
              <NativeSelect
                aria-label="Epic"
                value={filters.epic}
                onChange={(e) => change({ ...filters, epic: e.target.value })}
              >
                <option value="">All epics</option>
                {board.epics.map((e) => (
                  <option value={e.id} key={e.id}>
                    {e.title}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label>
              Sprint
              <NativeSelect
                aria-label="Sprint"
                value={filters.sprint}
                onChange={(e) => change({ ...filters, sprint: e.target.value })}
              >
                <option value="">All sprints</option>
                {board.sprints.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.title} · {s.phase}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label>
              Assignee
              <NativeSelect
                aria-label="Assignee"
                value={filters.assignee}
                onChange={(e) => change({ ...filters, assignee: e.target.value })}
              >
                <option value="">All assignees</option>
                {agents.map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            {(['label', 'milestone', 'priority'] as const).map((key) => {
              const title = key[0].toUpperCase() + key.slice(1)
              const options =
                key === 'priority'
                  ? priorities
                  : Array.from(
                      new Set(
                        board.issues.flatMap((i) =>
                          key === 'label' ? (i.labels ?? []) : i.milestone ? [i.milestone] : [],
                        ),
                      ),
                    ).sort()
              return (
                <label key={key}>
                  {title}
                  <NativeSelect
                    aria-label={title}
                    value={filters[key]}
                    onChange={(e) => change({ ...filters, [key]: e.target.value })}
                  >
                    <option value="">
                      {key === 'priority' ? 'All priorities' : 'All ' + key + 's'}
                    </option>
                    {options.map((v) => (
                      <option value={v} key={v}>
                        {v}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              )
            })}
            <label className="flex gap-2 items-center">
              <input
                type="checkbox"
                checked={filters.blocked}
                onChange={(e) => change({ ...filters, blocked: e.target.checked })}
              />
              Blocked only
            </label>
            <p className="text-xs text-muted-foreground">
              Search by typing <code>is:open no:assignee</code>, <code>label:"needs review"</code>{' '}
              or <code>-type:bug</code>.
            </p>
          </PopoverContent>
        </Popover>
        <div className="grow" />
        {active && (
          <button
            className="kb-active"
            title={active.goal || active.title}
            aria-pressed={filters.sprint === active.id}
            onClick={() =>
              change({ ...filters, sprint: filters.sprint === active.id ? '' : active.id })
            }
          >
            <CirclePlay size={14} />
            <span>{active.title}</span>
          </button>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={() => open({ mode: 'planning' })}
          aria-label="Planning"
          title="Plan sprints and epics"
        >
          <Layers />
          <span className="kb-caption">Planning</span>
        </Button>
        <Button size="sm" onClick={() => open({ mode: 'create', column: 'backlog' })}>
          <Plus />
          New issue
        </Button>
      </div>
      {count > 0 && (
        <div className="kb-summary">
          <span>{names.join(' · ')}</span>
          <Button size="xs" variant="ghost" onClick={() => change({ ...all, query })}>
            <X />
            Clear filters
          </Button>
        </div>
      )}
    </>
  )
}

function Card({
  issue,
  board,
  drag,
  meta,
}: {
  meta: Summary
  issue: Issue
  board: Board
  drag: (id?: string) => void
}) {
  const { agents, select, busy } = useBoard()
  const owner = agents.find((a) => a.id === issue.assignee)
  const epic = board.epics.find((e) => e.id === issue.epic)
  const sprint = board.sprints.find((s) => s.id === issue.sprint)
  const Kind = types[issue.kind]
  return (
    <button
      className="kb-card"
      onClick={() => select(issue.id)}
      draggable={!busy && !issue.ticket}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', issue.id)
        drag(issue.id)
      }}
      onDragEnd={() => drag()}
    >
      <span className="kb-ref">
        <Kind className={'kb-' + issue.kind} size={14} aria-label={issue.kind} />
        {issue.id}
        {issue.ticket && <Link2 size={13} aria-label="Linked goal" />}
        <span className={'kb-rank kb-' + issue.priority} title={issue.priority + ' priority'}>
          <ChartNoAxesColumn size={14} />
          {issue.priority}
        </span>
      </span>
      <strong>{issue.title}</strong>
      <Details issue={issue} meta={meta} />
      {issue.blocked && (
        <span className="kb-blocked">
          <CircleSlash size={13} />
          <span>{issue.blocked}</span>
        </span>
      )}
      {issue.deliveryBlock && (
        <span className="kb-blocked">
          <CircleSlash size={13} />
          <span>{issue.deliveryBlock}</span>
        </span>
      )}
      {epic && (
        <span className="kb-epic">
          <Layers size={12} />
          <span>{epic.title}</span>
        </span>
      )}
      <span className="kb-meta">
        {owner ? (
          <>
            <Portrait name={agentRole(owner)} />
            <span title={owner.name}>{owner.name}</span>
          </>
        ) : (
          <>
            <UserRound size={13} />
            <span>{issue.assignee || 'Unassigned'}</span>
          </>
        )}
        {sprint && <span title={sprint.title}>{sprint.title}</span>}
        {issue.points !== undefined && <b>{issue.points} pt</b>}
      </span>
    </button>
  )
}

export function BoardView() {
  const { agents, board, busy, error, refresh, submit, selected, select } = useBoard()
  const [panel, open] = useState<Panel>({ mode: 'idle' })
  const [filters, change] = useState(() => ({
    ...all,
    epic: board?.epics.find((e) => e.id === selected)?.id ?? '',
    sprint: board?.sprints.find((s) => s.id === selected)?.id ?? '',
  }))
  const [moving, drag] = useState<{ id: string; revision: number }>()
  const [over, hover] = useState<Column>()
  const issue = board?.issues.find((i) => i.id === selected)
  const dragged =
    moving && moving.revision === board?.revision
      ? board.issues.find((i) => i.id === moving.id)
      : undefined
  function close() {
    open({ mode: 'idle' })
    select()
  }
  function endDrag() {
    drag(undefined)
    hover(undefined)
  }
  const [list, switchView] = useState(false)
  const [scope, filter] = useState<Scope>('all')
  const [sort, order] = useState<Sort>('newest')
  const index = board ? indexIssues(board) : new Map<string, Summary>()
  const results = board
    ? searchIssues(board, index, filters, new Map(agents.map((a) => [a.id, a.name])), sort)
    : []
  const visible = results.filter(
    (i) => scope === 'all' || (i.column === 'done') === (scope === 'closed'),
  )
  return (
    <section className="kb" aria-label="Issue board" aria-busy={busy}>
      {error && (
        <div role="alert" className="kb-error">
          <AlertOctagon size={15} />
          {error}
          <Button variant="outline" size="xs" disabled={busy} onClick={refresh}>
            <RefreshCw />
            Refresh
          </Button>
        </div>
      )}
      {!board ? (
        !error && <p role="status">Loading board…</p>
      ) : (
        <>
          <Toolbar board={board} filters={filters} change={change} open={open} />
          <ViewControls
            list={list}
            switchView={switchView}
            scope={scope}
            filter={filter}
            matches={results}
            sort={sort}
            order={order}
          />
          {list && visible.length ? (
            <TriageList
              key={JSON.stringify([board.revision, filters, scope, sort])}
              board={board}
              rows={visible}
              index={index}
            />
          ) : (
            <div className="kb-grid">
              {!list &&
                columns.map((column) => {
                  const rows = visible.filter((i) => i.column === column)
                  const points = rows.reduce((n, i) => n + (i.points ?? 0), 0)
                  const Symbol = symbols[column]
                  const allowed =
                    dragged &&
                    !dragged.ticket &&
                    dragged.column !== column &&
                    !busy &&
                    !(dragged.blocked && column === 'done') &&
                    !(
                      (column === 'doing' || column === 'done') &&
                      index.get(dragged.id)?.pending.length
                    ) &&
                    !board.sprints.some((s) => s.id === dragged.sprint && s.phase === 'closed')
                  return (
                    <section
                      key={column}
                      className="kb-lane"
                      aria-label={stages[column]}
                      data-drop={!!allowed && over === column}
                      onDragOver={(e) => {
                        if (allowed) {
                          e.preventDefault()
                          hover(column)
                        } else hover(undefined)
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                          hover(undefined)
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        endDrag()
                        if (allowed && e.dataTransfer.getData('text/plain') === dragged.id)
                          void submit({ type: 'update', id: dragged.id, changes: { column } })
                      }}
                    >
                      <div className="kb-heading">
                        <Symbol size={15} className={'kb-' + column} />
                        <h3>{stages[column]}</h3>
                        <span>{rows.length}</span>
                        {points > 0 && <small>{points} pt</small>}
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={'Add issue to ' + stages[column]}
                          onClick={() => open({ mode: 'create', column })}
                        >
                          <Plus />
                        </Button>
                      </div>
                      <div className="kb-list">
                        {rows.map((i) => (
                          <Card
                            key={i.id}
                            meta={index.get(i.id)!}
                            board={board}
                            issue={i}
                            drag={(id) => (id ? drag({ id, revision: board.revision }) : endDrag())}
                          />
                        ))}
                      </div>
                    </section>
                  )
                })}
              {!visible.length && (
                <div className="kb-empty">
                  <Columns3 size={30} />
                  <h3>{board.issues.length ? 'No matching issues' : 'Plan your first issue'}</h3>
                  {board.issues.length ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        change(all)
                        filter('all')
                      }}
                    >
                      Clear search and filters
                    </Button>
                  ) : (
                    <>
                      <p>Assign an expert, set a priority and discuss the work in Team.</p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => open({ mode: 'create', column: 'backlog' })}
                      >
                        <Plus />
                        Create issue
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          {issue ? (
            <IssueDialog
              key={issue.id}
              createChild={(parent) => {
                select()
                open({ mode: 'create', column: 'backlog', parent })
              }}
              issue={issue}
              board={board}
              close={close}
            />
          ) : panel.mode === 'create' ? (
            <IssueDialog
              board={board}
              defaults={{
                column: panel.column,
                parent: panel.parent?.id,
                milestone: panel.parent?.milestone ?? filters.milestone,
                labels: filters.label ? [filters.label] : [],
                priority: priorities.find((p) => p === filters.priority),
                epic: panel.parent?.epic ?? filters.epic,
                sprint: board.sprints.find((s) => s.id === filters.sprint && s.phase !== 'closed')
                  ?.id,
                assignee: filters.assignee,
              }}
              close={close}
              created={() => {
                filter('all')
                change(all)
                close()
              }}
            />
          ) : panel.mode === 'planning' ? (
            <Planning
              board={board}
              close={close}
              show={(filter) => {
                change({ ...all, ...filter })
                close()
              }}
            />
          ) : null}
        </>
      )}
    </section>
  )
}
