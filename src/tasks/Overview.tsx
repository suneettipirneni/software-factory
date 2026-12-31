import { useProjectWork } from '../production/ProjectWork'
import { sessionCode } from '../../shared/sessionCode.ts'
import { Fragment } from 'react'
import type { Layout } from '../../shared/contracts'
import { Watchlist } from '../workspace/DeskControls'
import type { Draft, RecordItem } from '../workspace/library'
import { Portrait } from '../workspace/Crew'
import { metrics, newest } from './metrics'
import { useState } from 'react'
import {
  Target,
  GitBranch,
  ArrowRight,
  FileDiff,
  Terminal,
  ClipboardCheck,
  Files,
  MessagesSquare,
  TriangleAlert,
  Bell,
  ChevronRight,
  ChevronLeft,
  ArrowUpRight,
  GitPullRequest,
  CodeXml,
  Layers,
  RefreshCcw,
  FlaskConical,
  AlarmClock,
  Funnel,
  ArrowDownWideNarrow,
  Check,
  Pin,
} from 'lucide-react'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Menu } from '@/ui'
import { duration } from './display'
import { colors, type Task } from './types'
import { toast } from 'sonner'
import { currentWork } from './activity'
import { outcome } from './display'
import { matches } from './filters'
import { taskName } from './identity'
type Props = {
  manager?: string
  draftState: 'resume' | 'compose'
  discuss: (text?: string) => void
  layout: Layout
  start: (draft: Draft) => void
  playbooks: RecordItem[]
  recent: Task[]
  launch: (name: string) => void
  tasks: Task[]
  filter: string
  filterBy: (v: string) => void
  show: (task: Task, tab?: string) => void
  update: (id: number, p: Partial<Task>) => void
  all: () => void
}
function Focus({ tasks, show, update, all }: Props) {
  const [index, set] = useState(0)
  const due = tasks.filter(
    (t) => t.stage === 'Review' && !t.following && (!t.snooze || t.snooze <= Date.now()),
  )
  due.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  const { desk, decisions, openItem } = useProjectWork()
  const n = due.length + decisions.length
  const item = decisions[index % n]
  const task = due[(index % n) - decisions.length]
  const stats = task && metrics(task)
  function snooze(minutes: number) {
    update(task.id, { snooze: Date.now() + minutes * 60000 })
    toast('Review snoozed', {
      action: { label: 'Undo', onClick: () => update(task.id, { snooze: undefined }) },
    })
  }
  return (
    <section className="focus-card">
      <div className="panel-title">
        <Bell />
        <button onClick={all}>Needs you</button>
        <Badge variant="secondary">{n}</Badge>
        {n > 0 && (
          <small className="focus-page">
            {(index % n) + 1} of {n}
          </small>
        )}
        <div className="flex-1" />
        <Button
          size="icon-sm"
          disabled={n < 2}
          variant="ghost"
          aria-label="Previous review"
          onClick={() => set((index + n - 1) % n)}
        >
          <ChevronLeft />
        </Button>
        <Button
          size="icon-sm"
          disabled={n < 2}
          variant="ghost"
          aria-label="Next review"
          onClick={() => set((index + 1) % n)}
        >
          <ChevronRight />
        </Button>
      </div>
      {item ? (
        <div className="focus-content" key={item.id}>
          <div className="focus-id">
            {item.kind === 'trial'
              ? 'Skill trial'
              : item.kind === 'landing'
                ? 'Landing queue'
                : 'Goal'}
          </div>
          <h2>{item.title}</h2>
          <p className="line-clamp-2 wrap-anywhere">{item.detail}</p>
          <div>
            <Button disabled={desk.phase === 'writing'} onClick={() => openItem(item)}>
              <ClipboardCheck />
              {item.action}
            </Button>
          </div>
        </div>
      ) : !task ? (
        <div className="clear">
          <Check /> No pending decisions
        </div>
      ) : (
        <div className="focus-content" key={task.id}>
          <div className="focus-id">
            {sessionCode(task.id)}
            <span>·</span>
            {task.source}
            <span>·</span>
            {outcome(task)}
          </div>
          <h2>{task.title}</h2>
          <p>
            <GitBranch />
            {task.branch || task.repo}
          </p>
          <div className="evidence-shortcuts">
            <Button variant="ghost" size="sm" onClick={() => show(task, 'Changes')}>
              <FileDiff />
              {stats.files} {stats.files === 1 ? 'file' : 'files'}{' '}
              {stats.added + stats.removed > 0 && (
                <>
                  <span className="plus">+{stats.added}</span>
                  <span className="minus">−{stats.removed}</span>
                </>
              )}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => show(task, 'Commands')}>
              <Terminal />
              {stats.tools} {stats.tools === 1 ? 'step' : 'steps'}
              {stats.failed > 0 && ' · ' + stats.failed + ' failed'}
            </Button>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => show(task, 'Review')}>
              <ClipboardCheck />
              Review delivery
            </Button>
            <Menu
              label="Snooze"
              trigger={
                <>
                  <AlarmClock />
                  Snooze
                </>
              }
            >
              {[
                [15, '15 minutes'],
                [60, '1 hour'],
                [1440, '1 day'],
              ].map(([min, label]) => (
                <DropdownMenuItem key={min} onSelect={() => snooze(Number(min))}>
                  {label}
                </DropdownMenuItem>
              ))}
            </Menu>
          </div>
        </div>
      )}
    </section>
  )
}
function QuickDraft({
  start,
  manager,
  discuss,
  draftState,
}: Pick<Props, 'start' | 'manager' | 'discuss' | 'draftState'>) {
  const [text, edit] = useState('')
  const body = text.trim()
  const resume = draftState === 'resume' && !body
  const tooLong = body.length > 2000
  function session() {
    const [first, ...lines] = body.split('\n')
    start({
      title: first.slice(0, 120),
      instructions: first.length > 120 ? body : lines.join('\n').trim(),
    })
  }
  return (
    <section className="quick-draft">
      <header>
        {manager ? <Portrait name="Lead" /> : <MessagesSquare size={18} />}
        <div>
          {resume ? (
            <h2>Continue your Team draft</h2>
          ) : (
            <label htmlFor="quick-draft">
              {manager ? 'What should we work on?' : 'What should Codex work on?'}
            </label>
          )}
          <small>{manager ? manager + ' · Delivery manager' : 'Team · #general'}</small>
        </div>
      </header>
      {!resume && (
        <>
          <Textarea
            id="quick-draft"
            value={text}
            onChange={(e) => edit(e.target.value)}
            maxLength={15000}
            placeholder="Describe a change, bug or question…"
            aria-describedby="draft-hint"
          />
          <small id="draft-hint" role="status">
            {draftState === 'resume'
              ? 'Another draft is open in Team. Clear this text to resume it.'
              : tooLong
                ? 'Shorten to 2,000 characters for Team or use a session.'
                : 'Review in Team before sending.'}
          </small>
        </>
      )}
      <div>
        <Button
          variant="ghost"
          size="sm"
          title="Prepare a separate Codex session"
          disabled={!resume && !body}
          onClick={resume ? () => start({}) : session}
        >
          <Terminal /> {manager || resume ? 'New session' : 'Prepare draft'}
        </Button>
        <Button
          size="sm"
          disabled={draftState === 'resume' ? !resume : tooLong}
          onClick={() => discuss(body || undefined)}
        >
          {resume ? 'Resume draft' : 'Open in Team'} <ArrowRight />
        </Button>
      </div>
    </section>
  )
}
export function Overview(props: Props) {
  const { tasks, filter, filterBy, show } = props
  const { desk, openTicket, decisions } = useProjectWork()
  const running =
    desk.data?.tickets.filter(
      (t) => t.phase === 'researching' || t.phase === 'building' || t.phase === 'backlog',
    ) ?? []
  const ongoing = !!running.length && (
    <section className="shortcuts">
      <div className="panel-title">
        <h2>Goals</h2>
      </div>
      {running.slice(0, 3).map((t) => (
        <Button variant="ghost" key={t.id} onClick={() => openTicket(t.id)}>
          <Target />
          <span className="truncate">{t.title}</span>
          <small>
            {t.phase === 'researching'
              ? 'Researching'
              : t.phase === 'building'
                ? 'Building'
                : 'Backlog'}
          </small>
          <ArrowUpRight />
        </Button>
      ))}
    </section>
  )
  const [sort, setSort] = useState('Default')
  const rows = tasks.filter((t) => matches(t, filter))
  const exceptions = ['Failed', 'Interrupted', 'Paused', 'Snoozed', 'Open threads']
    .map((name) => ({
      name,
      count: tasks.filter((t) => matches(t, name)).length,
    }))
    .filter((item) => item.count)
  rows.sort((a, b) =>
    sort === 'Title'
      ? a.title.localeCompare(b.title)
      : sort === 'Duration'
        ? b.seconds - a.seconds
        : sort === 'Newest'
          ? newest(a, b)
          : Number(!!b.pinned) - Number(!!a.pinned),
  )
  const shortcuts = (
    <section className="shortcuts">
      <div className="panel-title">
        <h2>Quick start</h2>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => props.launch('Playbooks')}>
          Playbooks <ArrowRight />
        </Button>
      </div>
      {props.playbooks.slice(0, 3).map((book) => (
        <Button
          key={book.id}
          variant="ghost"
          onClick={() =>
            props.start({ title: book.name, playbook: book.id, profile: book.profile })
          }
        >
          <Portrait name={book.profile || 'Builder'} />
          <span className="truncate">{book.name}</span>
          <small>{book.profile}</small>
          <ArrowUpRight />
        </Button>
      ))}
    </section>
  )
  const recent = props.recent.length > 0 && (
    <section className="shortcuts">
      <div className="panel-title">
        <h2>Recently completed</h2>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => props.launch('History')}>
          History <ArrowRight />
        </Button>
      </div>
      {[...props.recent]
        .sort(newest)
        .slice(0, 3)
        .map((t) => (
          <Button key={t.id} variant="ghost" onClick={() => show(t)}>
            <Check />
            <span className="truncate">{t.title}</span>
            <small>{outcome(t)}</small>
          </Button>
        ))}
    </section>
  )
  if (!tasks.length)
    return (
      <aside className="overview">
        {!!decisions.length && !props.layout.hidden.includes('Needs you') && <Focus {...props} />}
        {ongoing}
        <QuickDraft
          start={props.start}
          manager={props.manager}
          discuss={props.discuss}
          draftState={props.draftState}
        />
        <section className="session-panel">
          <div className="panel-title">Workspace actions</div>
          {(
            [
              ['Codebase', 'Browse source', 'Select files and line ranges for Codex', CodeXml],
              ['Goals', 'Run a delivery goal', 'Plan, build, test and review', Target],
              ['Reports', 'Import a brief', 'Queue work from Markdown', Files],
              ['Team', 'Start a discussion', 'Compare two Codex perspectives', MessagesSquare],
              ['Friction', 'Report a blocker', 'Keep track of recurring issues', TriangleAlert],
            ] as const
          ).map(([name, title, sub, Icon]) => (
            <Button
              key={name}
              variant="ghost"
              className="session-row"
              onClick={() => props.launch(name)}
            >
              <span className="tile">
                <Icon />
              </span>
              <span>
                <strong>{title}</strong>
                <small>{sub}</small>
              </span>
              <ChevronRight className="ml-auto" />
            </Button>
          ))}
        </section>
        {!props.layout.hidden.includes('Quick start') && shortcuts}
        {!props.layout.hidden.includes('Recently completed') && recent}
      </aside>
    )
  const sessions = (
    <>
      {ongoing}
      <section className="session-panel">
        <div className="panel-title">
          <h2>Sessions</h2>
          <Badge variant="secondary">{rows.length}</Badge>
          <div className="flex-1" />
          <Menu label="Filter sessions" icon trigger={<Funnel />}>
            {[
              'All',
              'Pinned',
              'Active',
              'Missing evidence',
              'Unchecked',
              'With changes',
              'Queued',
              'Planning',
              'Building',
              'Testing',
              'Review',
              'Codex',
              'Transcript',
              'Demo',
              'Local',
            ].map((f) => (
              <DropdownMenuItem key={f} onSelect={() => filterBy(f)}>
                {f}
                {filter === f && <Check />}
              </DropdownMenuItem>
            ))}
          </Menu>
          <Menu label="Sort sessions" icon trigger={<ArrowDownWideNarrow />}>
            {['Default', 'Newest', 'Title', 'Duration'].map((s) => (
              <DropdownMenuItem key={s} onSelect={() => setSort(s)}>
                {s}
                {sort === s && <Check />}
              </DropdownMenuItem>
            ))}
          </Menu>
        </div>
        {exceptions.length > 0 && (
          <div className="overview-exceptions" role="group" aria-label="Session filters">
            {exceptions.map(({ name, count }) => (
              <Button
                key={name}
                size="sm"
                variant="ghost"
                aria-pressed={filter === name}
                onClick={() => filterBy(filter === name ? 'All' : name)}
              >
                <b>{count}</b> {name}
              </Button>
            ))}
          </div>
        )}
        {filter !== 'All' && (
          <Button
            size="sm"
            className="mx-4 mb-1"
            variant="secondary"
            onClick={() => filterBy('All')}
          >
            {filter} · Clear filter
          </Button>
        )}
        <div className="session-feed">
          {rows.map((t) => {
            const Icon = t.pinned
              ? Pin
              : {
                  Review: GitPullRequest,
                  Building: CodeXml,
                  Planning: Layers,
                  Queued: RefreshCcw,
                  Testing: FlaskConical,
                  Done: Check,
                }[t.stage]
            return (
              <Button
                className="session-row"
                title={[taskName(t), t.repo, t.branch].filter(Boolean).join(' · ')}
                variant="ghost"
                key={t.id}
                onClick={() => show(t)}
                style={
                  {
                    '--tone': t.outcome === 'failed' ? '#fa8987' : colors[t.stage],
                  } as React.CSSProperties
                }
              >
                <span className="tile">
                  <Icon />
                </span>
                <span className="min-w-0 flex-1">
                  <strong>{t.title}</strong>
                  <small>
                    <em>{outcome(t)}</em> · {taskName(t)} ·{' '}
                    {t.following ? currentWork(t).label : t.repo}
                  </small>
                </span>
                <span className="row-time">
                  {matches(t, 'Snoozed') ? (
                    <>
                      <AlarmClock className="inline size-3" />{' '}
                      {Math.ceil((t.snooze! - Date.now()) / 60000)}m
                    </>
                  ) : t.stage === 'Queued' ? (
                    sessionCode(t.id)
                  ) : (
                    duration(t.seconds)
                  )}
                </span>
              </Button>
            )
          })}
          {!rows.length && <p className="p-5 text-muted-foreground">No matching sessions</p>}
        </div>
      </section>
    </>
  )
  const panels = {
    'Needs you': <Focus {...props} />,
    Sessions: sessions,
    'Quick start': shortcuts,
    'Recently completed': recent,
    Watchlist: (
      <Watchlist
        tasks={[...tasks, ...props.recent.filter((t) => t.stage === 'Done')]}
        show={show}
      />
    ),
  }
  return (
    <aside className="overview">
      {props.layout.order
        .filter((k) => !props.layout.hidden.includes(k))
        .map((k) => (
          <Fragment key={k}>{panels[k]}</Fragment>
        ))}
    </aside>
  )
}
