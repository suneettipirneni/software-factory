import { ProjectError, useProjectWork } from '../production/ProjectWork'
import { searchReviews, matchesReview, type ReviewItem } from '../production/reviews'
import { ProjectReviews } from './ProjectReviews'
import { useWorkSearch } from './useWorkSearch'
import { current, type WorkHit } from './workSearch'
import { sessionCode } from '../../shared/sessionCode.ts'
import { taskRole, sessionAgent, viewAgent } from '../tasks/identity.ts'
import { reviewHint } from '../transcript/delivery'
import { NextDecision, Organize, branch } from './Organization'
import type { Draft } from '../workspace/library'
import { Folder } from 'lucide-react'
import { useBoard } from '../board/useBoard'
import { TeamRow } from './TeamSession'
import { onPage, teamMatches, sessionText, type SessionRow, type TeamSession } from './teamSessions'
import { SessionPulse } from './SessionPulse'
import { matches } from './filters'
import './sessions.css'
import type { RecordItem, SessionView } from '../../shared/contracts'
import { SessionViews, SelectionActions } from './SessionViews'
import { metrics, newest } from './metrics'
import { Checkbox } from '@/components/ui/checkbox'
import { duration } from './display'
import { Status } from './Status'
import { Portrait } from '../workspace/Crew'
import { ArrowUpDown, Plus, Check, Columns3, Ellipsis, Funnel, List, Pin } from 'lucide-react'
import { Fragment, useState } from 'react'
import { SessionDisplay } from './SessionDisplay'
import { workspaceId } from '../workspace/storage'
import { groupRows, readDisplay, queueSignal, transition, type Selection } from './sessionQueue'
import { toast } from 'sonner'
import { motion, useReducedMotion } from 'motion/react'
import {
  Table,
  TableBody,
  TableRow,
  TableCell,
  TableHead,
  TableHeader,
} from '@/components/ui/table'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Empty, EmptyTitle } from '@/components/ui/empty'
import { colors, stations, type Task } from './types'
import { Menu } from '../ui'

// Clock and streaming updates retain the other rows by reference. Agent names
// can change independently, so include the current display name in the cache.
const searchText = new WeakMap<Task, { agent: string; text: string }>()
function metadataText(task: Task, agent: string) {
  const cached = searchText.get(task)
  if (cached?.agent === agent) return cached.text
  const text = [
    sessionCode(task.id),
    task.title,
    task.repo,
    task.profile,
    agent,
    taskRole(task),
    task.branch,
    task.source,
    task.folder,
  ]
    .join(' ')
    .toLowerCase()
  searchText.set(task, { agent, text })
  return text
}

// Mount counts only while the menu is open. Some filters scan the full transcript.
function QueueFilters({
  team,
  decisions,
  rows,
  match,
  filter,
  setFilter,
}: {
  team: TeamSession[]
  decisions: ReviewItem[]
  rows: Task[]
  match: (t: Task, f: string) => boolean
  filter: string
  setFilter: (v: string) => void
}) {
  return (
    <>
      {' '}
      {[
        'All',
        ...(decisions.length || filter === 'Decisions' ? ['Decisions'] : []),
        'Pinned',
        'Active',
        'Live',
        'Blocked',
        'Ready',
        'Unknown',
        'Inspect',
        'Open threads',
        'With changes',
        'Approved',
        'Unchecked',
        'Failed',
        'Failed commands',
        'Interrupted',
        'Recovered',
        'Snoozed',
        'Missing evidence',
        ...stations,
        'Queued',
        'Paused',
        'Codex',
        'Transcript',
        'Demo',
        'Local',
      ].map((f) => (
        <DropdownMenuItem
          key={f}
          aria-label={f === 'Unknown' ? 'Check prerequisites' : f}
          onSelect={() => setFilter(f)}
        >
          {f === 'Unknown' ? 'Check prerequisites' : f}
          <span aria-hidden="true" className="ml-auto font-mono text-xs text-muted-foreground">
            {rows.filter((t) => match(t, f)).length +
              team.filter((row) => teamMatches(row, f)).length +
              decisions.filter((item) => matchesReview(item, f)).length}
          </span>
          {f === filter && <Check />}
        </DropdownMenuItem>
      ))}
    </>
  )
}

function Delta({ task }: { task: Task }) {
  const { added: add, removed: del } = metrics(task)
  return add + del ? (
    <>
      <span className="plus">+{add}</span> <span className="minus">−{del}</span>
    </>
  ) : (
    <>—</>
  )
}
export function TaskList({
  teamRows = [],
  initial,
  agents: roster = [],
  startDraft,
  tasks,
  projectTasks,
  project,
  start,
  title,
  select: openTask,
  filter,
  setFilter,
  update,
  duplicate,
}: {
  teamRows?: TeamSession[]
  agents?: RecordItem[]
  initial?: SessionView
  startDraft: (d: Draft) => void
  projectTasks?: Task[]
  tasks: Task[]
  project: string
  start: () => void
  title: string
  select: (t: Task, tab?: string, queue?: number[]) => void
  filter: string
  setFilter: (v: string) => void
  update: (id: number, patch: Partial<Task>) => void
  duplicate: (task: Task) => void
}) {
  const reduced = useReducedMotion()
  const displayKey = JSON.stringify(['session-display', workspaceId, project, title])
  const [display, setDisplay] = useState(() => {
    try {
      return readDisplay(sessionStorage.getItem(displayKey))
    } catch {
      return readDisplay(null)
    }
  })
  const pageRows = tasks.filter((t) => project === 'All projects' || t.repo === project)
  const graph =
    projectTasks?.filter((t) => project === 'All projects' || t.repo === project) ?? pageRows
  const signals = new Map(pageRows.map((t) => [t.id, queueSignal(t, graph, !!projectTasks)]))
  const [edit, organize] = useState<Task[] | 'stale'>()
  const [folder, move] = useState(initial?.folder || '')
  const folders = Array.from(new Set(pageRows.flatMap((t) => (t.folder ? [t.folder] : []))))
  const [query, search] = useState(initial?.query ?? '')
  const [sort, setSort] = useState(initial?.sort ?? 'Default')
  const [layout, setLayout] = useState<'list' | 'board'>(initial?.layout ?? 'list')
  const [agent, setAgent] = useState(() => (initial ? viewAgent(initial, roster) : 'All agents'))
  const [source, setSource] = useState(initial?.source ?? 'All sources')
  const [selected, pick] = useState<Selection>({ ids: [] })
  const clear = () => pick({ ids: [] })
  const label = (task: Task) => sessionAgent(task, roster)
  const { board } = useBoard()
  const issues = new Map(board?.issues.map((i) => [i.ticket, i.id]))
  const team = teamRows
    .map((row) => ({ ...row, code: issues.get(row.ticket.id) ?? row.code }))
    .filter((row) => onPage(row, title) && (project === 'All projects' || row.repo === project))
  const agents = Array.from(
    new Set([...pageRows.map(label), ...team.flatMap((row) => row.members.map((p) => p.name))]),
  )
  const agentId = roster.find((a) => a.name === agent)?.id
  const state = {
    folder,
    page: title,
    project,
    query,
    agent,
    agentId,
    source,
    filter,
    sort,
    layout,
  }
  function reset() {
    move('')
    search('')
    setFilter('All')
    setAgent('All agents')
    setSource('All sources')
    setSort('Default')
    clear()
  }
  const needle = query.trim().toLowerCase()
  const { desk, run, decisions: projectDecisions } = useProjectWork()
  const reviewing = title === 'Needs review'
  const inbox = reviewing ? projectDecisions : []
  const decisions =
    !folder && agent === 'All agents' && (source === 'All sources' || source === 'Local')
      ? searchReviews(inbox, needle)
      : []
  const shownDecisions = decisions.filter((item) => matchesReview(item, filter))
  if (sort === 'Title') shownDecisions.sort((a, b) => a.title.localeCompare(b.title))
  const pendingReviews = reviewing && (desk.phase === 'error' || (!desk.data && !!desk.project))
  const candidates = pageRows.filter(
    (t) =>
      (!folder || t.folder === folder) &&
      (source === 'All sources' || t.source === source) &&
      (agent === 'All agents' || label(t) === agent),
  )
  const metadata = new Set<number>()
  const remaining = needle
    ? candidates.filter((t) => {
        const matched = metadataText(t, label(t)).includes(needle)
        if (matched) metadata.add(t.id)
        return !matched
      })
    : []
  const { results, searching } = useWorkSearch(
    remaining,
    needle,
    JSON.stringify([project, title, agent, source, folder]),
  )
  const hits = new Map<number, WorkHit>()
  const scoped = needle
    ? candidates.filter((t) => {
        if (metadata.has(t.id)) return true
        const row = results?.get(t.id)
        if (
          !row?.hit ||
          (!current(row, t) && !(t.following && t.job && row.job === t.job && t.repo === row.repo))
        )
          return false
        hits.set(t.id, row.hit)
        return true
      })
    : candidates
  const teamScope = team.filter(
    (row) =>
      !folder &&
      (source === 'All sources' || source === row.source) &&
      (agent === 'All agents' || row.members.some((p) => p.name === agent)) &&
      (!needle || sessionText(row).includes(needle)),
  )
  const allMatches = decisions.length + scoped.length + teamScope.length
  function matchLine(t: Task) {
    const hit = hits.get(t.id)
    if (!hit) return null
    const { category, snippet } = hit
    // Match the search index's whitespace folding and bounded preview.
    const term = needle.slice(0, 80).replace(/\s+/g, ' ')
    const start = snippet.toLowerCase().indexOf(term)
    const end = start + term.length
    return (
      <small className="work-match" title={snippet}>
        <b>{category}</b>
        {start < 0 ? (
          <bdi className="truncate">{snippet}</bdi>
        ) : (
          <bdi className="work-context">
            <bdi dir="rtl" className="truncate">
              <bdi dir="ltr">{snippet.slice(0, start)}</bdi>
            </bdi>
            <mark>{snippet.slice(start, end)}</mark>
            <bdi className="truncate">{snippet.slice(end)}</bdi>
          </bdi>
        )}
      </small>
    )
  }
  const match = (t: Task, f: string) => matches(t, f) || signals.get(t.id)?.kind === f
  const sorted: SessionRow[] = [
    ...teamScope.filter((row) => teamMatches(row, filter)),
    ...scoped.filter((t) => match(t, filter)),
  ]
  if (sort === 'Duration') sorted.sort((a, b) => b.seconds - a.seconds)
  if (sort === 'Newest')
    sorted.sort((a, b) =>
      'ticket' in a || 'ticket' in b ? (b.createdAt ?? 0) - (a.createdAt ?? 0) : newest(a, b),
    )
  if (sort === 'Title') sorted.sort((a, b) => a.title.localeCompare(b.title))
  if (sort === 'Default')
    sorted.sort((a, b) => Number('pinned' in b && !!b.pinned) - Number('pinned' in a && !!a.pinned))
  const grouped = layout === 'list' && display.group !== 'None'
  const sections = groupRows(sorted, grouped ? display.group : 'None', (t) =>
    'ticket' in t ? t.label : label(t),
  )
  // Only standalone sessions can be bulk edited. Team work is controlled by its manager.
  const editable = (t: SessionRow): t is Task => !('ticket' in t)
  const list = sections.flatMap(([, rows]) => rows.filter(editable))
  const visible = list.map((t) => t.id)
  const active = transition(selected, visible, { type: 'reconcile' })
  if (active !== selected) pick(active)
  function hint(t: Task) {
    const signal = signals.get(t.id)
    if (signal)
      return (
        <small className="queue-signal" data-kind={signal.kind} title={signal.text}>
          {signal.text}
        </small>
      )
    if (t.stage === 'Review') return <small className="review-reason">{reviewHint(t)}</small>
    return null
  }
  const select = (task: Task, tab?: string) =>
    openTask(task, tab ?? hits.get(task.id)?.tab, title === 'Needs review' ? visible : undefined)
  const selection = new Set(active.ids)
  if (
    edit &&
    edit !== 'stale' &&
    edit.some(
      (row) =>
        !list.some(
          (t) =>
            t.id === row.id &&
            t.repo === row.repo &&
            t.title === row.title &&
            t.folder === row.folder,
        ),
    )
  )
    organize('stale')
  const chosen = list.filter((t) => selection.has(t.id))
  return (
    <section className="tasks" aria-label="Sessions">
      {!reviewing && <ProjectError />}
      <div className="sessionbar">
        <h2>
          {title} <Badge variant="secondary">{sorted.length + shownDecisions.length}</Badge>
        </h2>
        <Input
          className="task-query"
          type="search"
          aria-label="Search sessions"
          placeholder="Search sessions and work…"
          title="Search titles, messages, commands, output, paths and review threads"
          value={query}
          onChange={(e) => {
            clear()
            search(e.target.value)
          }}
        />
        <Menu
          label="Filter sessions"
          chevron
          trigger={
            <>
              <Funnel data-icon="inline-start" />
              <span>{filter === 'All' ? 'Filter' : filter}</span>
            </>
          }
        >
          <QueueFilters
            team={teamScope}
            decisions={decisions}
            rows={scoped}
            match={match}
            filter={filter}
            setFilter={setFilter}
          />
        </Menu>
        <Menu
          label="Sort sessions"
          chevron
          trigger={
            <>
              <ArrowUpDown data-icon="inline-start" />
              <span>{sort === 'Default' ? 'Sort' : sort}</span>
            </>
          }
        >
          {['Default', 'Newest', 'Duration', 'Title'].map((f) => (
            <DropdownMenuItem key={f} onSelect={() => setSort(f)}>
              {f}
              {f === sort && <Check />}
            </DropdownMenuItem>
          ))}
        </Menu>
        <ToggleGroup
          value={layout}
          type="single"
          variant="outline"
          spacing={0}
          onValueChange={(v) => {
            if (v === 'list' || v === 'board') {
              clear()
              setLayout(v)
            }
          }}
        >
          <ToggleGroupItem value="list" aria-label="List view">
            <List />
          </ToggleGroupItem>
          <ToggleGroupItem value="board" aria-label="Board view">
            <Columns3 />
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      {(!!pageRows.length || !!team.length || !!inbox.length) && (
        <SessionPulse
          team={teamScope}
          decisions={decisions.length}
          page={title}
          rows={scoped}
          filter={filter}
          change={setFilter}
        />
      )}
      {edit === 'stale' ? (
        <div className="work-search-state" role="alert">
          Selection changed. Select the sessions again to organize them.
          <Button size="sm" variant="ghost" onClick={() => organize(undefined)}>
            Dismiss
          </Button>
        </div>
      ) : (
        edit && (
          <Organize
            rows={edit}
            tasks={pageRows}
            close={() => {
              organize(undefined)
              clear()
            }}
            update={update}
          />
        )
      )}
      {title === 'Needs review' && !chosen.length && (
        <NextDecision tasks={list} open={select} update={update} />
      )}
      <div className="list-context">
        {chosen.length ? (
          <SelectionActions
            organize={() => organize(chosen)}
            rows={chosen}
            review={() =>
              openTask(
                chosen[0],
                'Review',
                chosen.map((t) => t.id),
              )
            }
            select={select}
            clear={clear}
            apply={(patch) => {
              for (const t of chosen) update(t.id, patch)
              clear()
            }}
          />
        ) : (
          <>
            <Menu label="Filter by agent" chevron trigger={agent}>
              {['All agents', ...agents].map((a) => (
                <DropdownMenuItem key={a} onSelect={() => setAgent(a)}>
                  {a}
                  {agent === a && <Check />}
                </DropdownMenuItem>
              ))}
            </Menu>
            <Menu label="Filter by source" chevron trigger={source}>
              {['All sources', 'Codex', 'Local', 'Demo', 'Transcript'].map((s) => (
                <DropdownMenuItem key={s} onSelect={() => setSource(s)}>
                  {s}
                  {source === s && <Check />}
                </DropdownMenuItem>
              ))}
            </Menu>
            {(folder || !!folders.length) && (
              <Menu
                label="Filter by folder"
                trigger={
                  <>
                    <Folder />
                    {folder || 'Folders'}
                  </>
                }
                chevron
              >
                <DropdownMenuItem onSelect={() => move('')}>All folders</DropdownMenuItem>
                {folders.map((f) => (
                  <DropdownMenuItem key={f} onSelect={() => move(f)}>
                    {f}
                  </DropdownMenuItem>
                ))}
              </Menu>
            )}
            {(query ||
              folder ||
              filter !== 'All' ||
              source !== 'All sources' ||
              agent !== 'All agents' ||
              sort !== 'Default') && (
              <Button size="sm" variant="ghost" onClick={reset}>
                Reset
              </Button>
            )}
            <div className="flex-1" />
            {layout === 'list' && (
              <SessionDisplay
                display={display}
                change={(next) => {
                  setDisplay(next)
                  try {
                    sessionStorage.setItem(displayKey, JSON.stringify(next))
                  } catch {
                    toast('Display changed for this view only')
                  }
                }}
              />
            )}
            <SessionViews
              state={state}
              restore={(v) => {
                move(v.folder || '')
                setFilter(v.filter)
                search(v.query)
                setAgent(viewAgent(v, roster))
                setSource(v.source)
                setLayout(v.layout)
                setSort(v.sort)
                clear()
              }}
            />
          </>
        )}
      </div>
      {reviewing && desk.phase === 'error' && (
        <div role="alert" className="work-search-state">
          {desk.data ? 'Project decisions may be out of date.' : 'Project decisions unavailable.'}
          <Button variant="ghost" size="sm" onClick={() => run({ type: 'read' })}>
            Refresh decisions
          </Button>
        </div>
      )}
      {pendingReviews && desk.phase === 'loading' && (
        <div role="status" className="work-search-state">
          Checking project decisions…
        </div>
      )}
      {!!shownDecisions.length && (
        <ProjectReviews items={shownDecisions} withSessions={!!list.length} />
      )}
      {searching && (
        <div role="status" className="work-search-state">
          Searching session history…
        </div>
      )}
      {!sorted.length &&
      (searching || shownDecisions.length || pendingReviews) ? null : !sorted.length ? (
        <Empty>
          <EmptyTitle>
            {agent !== 'All agents' && !agents.includes(agent)
              ? 'No sessions for ' + agent + ' in this view'
              : inbox.length || (reviewing && (needle || filter !== 'All'))
                ? 'No matching reviews'
                : pageRows.length || team.length
                  ? 'No matching sessions'
                  : title === 'History'
                    ? 'No completed sessions'
                    : title === 'Needs review'
                      ? 'No pending reviews'
                      : 'No sessions yet'}
          </EmptyTitle>
          {needle && allMatches ? (
            <Button variant="outline" onClick={() => setFilter('All')}>
              Show {allMatches} {allMatches === 1 ? 'match' : 'matches'} in All
            </Button>
          ) : pageRows.length ||
            team.length ||
            inbox.length ||
            (reviewing && (needle || filter !== 'All')) ||
            agent !== 'All agents' ? (
            <Button variant="outline" onClick={reset}>
              Clear filters
            </Button>
          ) : (
            <Button variant="outline" onClick={() => start()}>
              <Plus />
              Create session
            </Button>
          )}
        </Empty>
      ) : layout === 'board' ? (
        <div className="board">
          {['Queued', 'Planning', 'Building', 'Testing', 'Review', 'Done'].map((stage) => {
            const rows = sorted.filter((t) => t.stage === stage)
            return rows.length ? (
              <section key={stage}>
                <h3>
                  <i style={{ background: colors[rows[0].stage] }} />
                  {stage} <Badge variant="secondary">{rows.length}</Badge>
                </h3>
                {rows.map((t) =>
                  'ticket' in t ? (
                    <TeamRow needle={needle} key={t.ticket.id} row={t} board />
                  ) : (
                    <motion.div key={t.id} layoutId={reduced ? undefined : 'board' + t.id}>
                      <Button
                        variant="outline"
                        onClick={() =>
                          select(
                            t,
                            hits.get(t.id)?.tab ??
                              (title === 'Needs review' ? 'Review' : undefined),
                          )
                        }
                      >
                        <small>
                          {sessionCode(t.id)} · {label(t)}
                        </small>
                        {t.title}
                        <small>
                          {t.repo} · {t.source}{t.outcome === 'paused' && ' · Paused'}
                        </small>
                        {matchLine(t)}
                        {hint(t)}
                      </Button>
                    </motion.div>
                  ),
                )}
              </section>
            ) : null
          })}
        </div>
      ) : (
        <Table
          className="sessions"
          data-density={display.compact ? 'compact' : 'normal'}
          data-hidden={display.hidden.join(' ')}
        >
          <TableHeader>
            <TableRow>
              {['Session', 'Agent', 'Status', 'Changes', 'Duration', ''].map((t) => (
                <TableHead key={t}>
                  {t === 'Session' ? (
                    <div className="session-identity">
                      <Checkbox
                        aria-label={
                          sorted.length === list.length
                            ? 'Select all visible sessions'
                            : 'Select standalone sessions'
                        }
                        disabled={!list.length}
                        checked={
                          (!!list.length && chosen.length === list.length) ||
                          (chosen.length > 0 ? 'indeterminate' : false)
                        }
                        onCheckedChange={(on) =>
                          pick(
                            transition(active, visible, {
                              type: 'batch',
                              ids: visible,
                              checked: !!on,
                            }),
                          )
                        }
                      />
                      {t}
                    </div>
                  ) : (
                    t
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sections.map(([key, rows]) => {
              const standalone = rows.filter(editable)
              const count = standalone.filter((t) => selection.has(t.id)).length
              const name = key || 'No folder'
              return (
                <Fragment key={key}>
                  {grouped && (
                    <TableRow className="queue-section">
                      <TableCell>
                        <div className="session-identity">
                          <Checkbox
                            aria-label={'Select group ' + name}
                            disabled={!standalone.length}
                            checked={
                              (!!standalone.length && count === standalone.length) ||
                              (count ? 'indeterminate' : false)
                            }
                            onCheckedChange={(on) =>
                              pick(
                                transition(active, visible, {
                                  type: 'batch',
                                  ids: standalone.map((t) => t.id),
                                  checked: !!on,
                                }),
                              )
                            }
                          />
                          <span className="truncate">{name}</span>
                          <span>{rows.length}</span>
                        </div>
                      </TableCell>
                      {/* Mirror responsive columns. A fixed colspan leaves phantom columns when hidden. */}
                      {['Agent', 'Status', 'Changes', 'Duration', 'Actions'].map((column) => (
                        <TableCell key={column} aria-hidden="true" />
                      ))}
                    </TableRow>
                  )}
                  {rows.map((t) =>
                    'ticket' in t ? (
                      <TeamRow needle={needle} key={t.ticket.id} row={t} />
                    ) : (
                      <TableRow
                        key={t.id}
                        className="row"
                        data-state={selection.has(t.id) ? 'selected' : undefined}
                        onClick={() =>
                          select(
                            t,
                            hits.get(t.id)?.tab ??
                              (title === 'Needs review' ? 'Review' : undefined),
                          )
                        }
                      >
                        <TableCell>
                          <div className="session-identity">
                            <Checkbox
                              aria-label={'Select ' + sessionCode(t.id)}
                              checked={selection.has(t.id)}
                              title="Shift-click to select a range"
                              onClick={(e) => {
                                e.stopPropagation()
                                pick(
                                  transition(active, visible, {
                                    type: 'toggle',
                                    id: t.id,
                                    range: e.shiftKey,
                                  }),
                                )
                              }}
                            />
                            <Button variant="ghost" className="session-name" title={t.title}>
                              <strong>
                                {t.pinned && <Pin />}
                                {t.title}
                              </strong>
                              <small className="queue-meta">
                                {sessionCode(t.id)}
                                <span className="session-inline-agent"> · {label(t)}</span> ·{' '}
                                {t.repo} · {t.source}{t.outcome === 'paused' && ' · Paused'}
                                {t.folder && ' · ' + t.folder}
                                {!!t.snooze && t.snooze > Date.now() ? ' · Snoozed' : ''}
                              </small>
                              {matchLine(t)}
                              {hint(t)}
                            </Button>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="agent">
                            <Portrait name={taskRole(t)} />
                            <span
                              title={
                                t.profile && t.profile !== label(t)
                                  ? 'Started as ' + t.profile
                                  : label(t)
                              }
                            >
                              {label(t)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <motion.div
                            key={t.stage}
                            initial={reduced ? false : { opacity: 0 }}
                            animate={{ opacity: 1 }}
                          >
                            <Status task={t} />
                          </motion.div>
                        </TableCell>
                        <TableCell>
                          <Delta task={t} />
                        </TableCell>
                        <TableCell>{duration(t.seconds)}</TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Menu
                            label={'Actions for ' + sessionCode(t.id)}
                            icon
                            trigger={<Ellipsis />}
                          >
                            <DropdownMenuItem onSelect={() => select(t)}>
                              Open session
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => update(t.id, { pinned: !t.pinned })}>
                              {t.pinned ? 'Unpin' : 'Pin to top'}
                            </DropdownMenuItem>
                            {!!t.snooze && t.snooze > Date.now() && (
                              <DropdownMenuItem
                                onSelect={() => update(t.id, { snooze: undefined })}
                              >
                                Unsnooze review
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onSelect={() => organize([t])}>
                              Rename or move
                            </DropdownMenuItem>
                            {t.stage !== 'Queued' && (
                              <DropdownMenuItem onSelect={() => startDraft(branch(t))}>
                                Branch from result
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onSelect={() => duplicate(t)}>
                              Duplicate as draft
                            </DropdownMenuItem>
                            {['Demo', 'Local'].includes(t.source) &&
                              !['Done', 'Review', 'Queued'].includes(t.stage) && (
                                <DropdownMenuItem
                                  onSelect={() => update(t.id, { paused: !t.paused })}
                                >
                                  {t.paused ? 'Resume' : 'Pause'}
                                </DropdownMenuItem>
                              )}
                          </Menu>
                        </TableCell>
                      </TableRow>
                    ),
                  )}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
