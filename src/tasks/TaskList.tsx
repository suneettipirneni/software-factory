import { useWorkSearch } from './useWorkSearch'
import { current, type WorkHit } from './workSearch'
import { sessionCode } from '../../shared/sessionCode.ts'
import { taskRole, sessionAgent, viewAgent } from '../tasks/identity.ts'
import { reviewHint } from '../transcript/delivery'
import { NextDecision, Organize, branch } from './Organization'
import type { Draft } from '../workspace/library'
import { Folder } from 'lucide-react'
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
import { useState } from 'react'
import { motion } from 'motion/react'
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
  initial,
  agents: roster = [],
  startDraft,
  tasks,
  project,
  start,
  title,
  select: openTask,
  filter,
  setFilter,
  update,
  duplicate,
}: {
  agents?: RecordItem[]
  initial?: SessionView
  startDraft: (d: Draft) => void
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
  const [edit, organize] = useState<Task[]>()
  const [folder, move] = useState(initial?.folder || '')
  const folders = Array.from(new Set(tasks.flatMap((t) => (t.folder ? [t.folder] : []))))
  const [query, search] = useState(initial?.query ?? '')
  const [sort, setSort] = useState(initial?.sort ?? 'Default')
  const [layout, setLayout] = useState<'list' | 'board'>(initial?.layout ?? 'list')
  const [agent, setAgent] = useState(() => (initial ? viewAgent(initial, roster) : 'All agents'))
  const [source, setSource] = useState(initial?.source ?? 'All sources')
  const [selected, pick] = useState<number[]>([])
  const label = (task: Task) => sessionAgent(task, roster)
  const agents = Array.from(new Set(tasks.map(label)))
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
    pick([])
  }
  const needle = query.trim().toLowerCase()
  const candidates = tasks.filter(
    (t) =>
      (project === 'All projects' || t.repo === project) &&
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
  const list = scoped.filter((t) => matches(t, filter))
  if (sort === 'Duration') list.sort((a, b) => b.seconds - a.seconds)
  if (sort === 'Newest') list.sort(newest)
  if (sort === 'Title') list.sort((a, b) => a.title.localeCompare(b.title))
  if (sort === 'Default') list.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  const select = (task: Task, tab?: string) =>
    openTask(
      task,
      tab ?? hits.get(task.id)?.tab,
      title === 'Needs review' ? list.map((t) => t.id) : undefined,
    )
  const selection = new Set(selected)
  const chosen = list.filter((t) => selection.has(t.id))
  return (
    <section className="tasks" aria-label="Sessions">
      <div className="sessionbar">
        <h2>
          {title} <Badge variant="secondary">{list.length}</Badge>
        </h2>
        <Input
          className="task-query"
          type="search"
          aria-label="Search sessions"
          placeholder="Search sessions and work…"
          title="Search titles, messages, commands, output, paths and review threads"
          value={query}
          onChange={(e) => search(e.target.value)}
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
          {[
            'All',
            'Pinned',
            'Active',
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
            <DropdownMenuItem key={f} onSelect={() => setFilter(f)}>
              {f}
              {f === filter && <Check />}
            </DropdownMenuItem>
          ))}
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
              pick([])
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
      {!!tasks.length && (
        <SessionPulse page={title} rows={scoped} filter={filter} change={setFilter} />
      )}
      {edit && (
        <Organize
          rows={edit}
          tasks={tasks}
          close={() => {
            organize(undefined)
            pick([])
          }}
          update={update}
        />
      )}
      {title === 'Needs review' && !chosen.length && (
        <NextDecision tasks={list} open={select} update={update} />
      )}
      <div className="list-context">
        {chosen.length ? (
          <SelectionActions
            organize={() => organize(chosen)}
            rows={chosen}
            select={select}
            clear={() => pick([])}
            apply={(patch) => {
              for (const t of chosen) update(t.id, patch)
              pick([])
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
                pick([])
              }}
            />
          </>
        )}
      </div>
      {searching && (
        <div role="status" className="work-search-state">
          Searching session history…
        </div>
      )}
      {!list.length && searching ? null : !list.length ? (
        <Empty>
          <EmptyTitle>
            {agent !== 'All agents' && !agents.includes(agent)
              ? 'No sessions for ' + agent + ' in this view'
              : tasks.length
                ? 'No matching sessions'
                : title === 'History'
                  ? 'No completed sessions'
                  : title === 'Needs review'
                    ? 'No pending reviews'
                    : 'No sessions yet'}
          </EmptyTitle>
          {needle && scoped.length ? (
            <Button variant="outline" onClick={() => setFilter('All')}>
              Show {scoped.length} {scoped.length === 1 ? 'match' : 'matches'} in All
            </Button>
          ) : tasks.length || agent !== 'All agents' ? (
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
            const rows = list.filter((t) => t.stage === stage)
            return rows.length ? (
              <section key={stage}>
                <h3>
                  <i style={{ background: colors[rows[0].stage] }} />
                  {stage} <Badge variant="secondary">{rows.length}</Badge>
                </h3>
                {rows.map((t) => (
                  <motion.div key={t.id} layoutId={'board' + t.id}>
                    <Button
                      variant="outline"
                      onClick={() =>
                        select(
                          t,
                          hits.get(t.id)?.tab ?? (title === 'Needs review' ? 'Review' : undefined),
                        )
                      }
                    >
                      <small>
                        {sessionCode(t.id)} · {label(t)}
                      </small>
                      {t.title}
                      <small>
                        {t.repo} · {t.source}
                      </small>
                      {matchLine(t)}
                      {title === 'Needs review' && <small>{reviewHint(t)}</small>}
                    </Button>
                  </motion.div>
                ))}
              </section>
            ) : null
          })}
        </div>
      ) : (
        <Table className="sessions">
          <TableHeader>
            <TableRow>
              {['Session', 'Agent', 'Status', 'Changes', 'Duration', ''].map((t) => (
                <TableHead key={t}>
                  {t === 'Session' ? (
                    <div className="session-identity">
                      <Checkbox
                        aria-label="Select all visible sessions"
                        checked={
                          chosen.length === list.length ||
                          (chosen.length > 0 ? 'indeterminate' : false)
                        }
                        onCheckedChange={(on) => pick(on ? list.map((t) => t.id) : [])}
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
            {list.map((t) => (
              <TableRow
                key={t.id}
                className="row"
                data-state={selection.has(t.id) ? 'selected' : undefined}
                onClick={() =>
                  select(
                    t,
                    hits.get(t.id)?.tab ?? (title === 'Needs review' ? 'Review' : undefined),
                  )
                }
              >
                <TableCell>
                  <div className="session-identity">
                    <Checkbox
                      aria-label={'Select ' + sessionCode(t.id)}
                      checked={selection.has(t.id)}
                      onClick={(e) => e.stopPropagation()}
                      onCheckedChange={(on) =>
                        pick(
                          on
                            ? [...chosen.map((row) => row.id), t.id]
                            : selected.filter((id) => id !== t.id),
                        )
                      }
                    />
                    <Button variant="ghost" className="session-name" title={t.title}>
                      <strong>
                        {t.pinned && <Pin />}
                        {t.title}
                      </strong>
                      <small>
                        {sessionCode(t.id)}
                        <span className="session-inline-agent"> · {label(t)}</span> · {t.repo} ·{' '}
                        {t.source}
                        {t.folder && ' · ' + t.folder}
                        {!!t.snooze && t.snooze > Date.now() ? ' · Snoozed' : ''}
                      </small>
                      {matchLine(t)}
                      {title === 'Needs review' && (
                        <small className="review-reason">{reviewHint(t)}</small>
                      )}
                    </Button>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="agent">
                    <Portrait name={taskRole(t)} />
                    <span
                      title={
                        t.profile && t.profile !== label(t) ? 'Started as ' + t.profile : label(t)
                      }
                    >
                      {label(t)}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  <motion.div key={t.stage} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    <Status task={t} />
                  </motion.div>
                </TableCell>
                <TableCell>
                  <Delta task={t} />
                </TableCell>
                <TableCell>{duration(t.seconds)}</TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Menu label={'Actions for ' + sessionCode(t.id)} icon trigger={<Ellipsis />}>
                    <DropdownMenuItem onSelect={() => select(t)}>Open session</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => update(t.id, { pinned: !t.pinned })}>
                      {t.pinned ? 'Unpin' : 'Pin to top'}
                    </DropdownMenuItem>
                    {!!t.snooze && t.snooze > Date.now() && (
                      <DropdownMenuItem onSelect={() => update(t.id, { snooze: undefined })}>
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
                        <DropdownMenuItem onSelect={() => update(t.id, { paused: !t.paused })}>
                          {t.paused ? 'Resume' : 'Pause'}
                        </DropdownMenuItem>
                      )}
                  </Menu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
