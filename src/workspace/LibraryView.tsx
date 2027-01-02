import { useInheritedModel } from '../workspace/inheritedModel'
import { colleague, missingSpecialists } from './agentProfiles'
import { useProjectWork } from '../production/ProjectWork'
import { ProjectKnowledge, KnowledgeTabs } from '../production/Knowledge'
import { AutomationHistory } from './AutomationHistory'
import { scheduleState } from '../../shared/libraryScope'
import { agentRole } from '../tasks/identity'
import { WorkspacePage, WorkspaceToolbar } from '@/components/ui/workspace'
import { toast } from 'sonner'
import './library.css'
import { ResourceActions } from './ResourceActions'
import { relatedSessions } from './resourceTools'
import { resumeTime } from '../../shared/schedule'
import { Portrait, portrait } from './Crew'
import { AgentWork } from './AgentWork'
import type { Task } from '../tasks/types'
import { lazy, Suspense, useState } from 'react'
import { BookOpen, Bot, Database, Settings2, History, Play, Plus, Zap } from 'lucide-react'
import { Choice } from '../ui'
import { Button } from '@/components/ui/button'
import { ResourceMenu } from './ResourceMenu'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyTitle } from '@/components/ui/empty'
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
  CardFooter,
} from '@/components/ui/card'
import { LibraryEditor } from './LibraryEditor'
import { consumers, LibraryPreview } from './LibraryPreview'
import type { Collection, Draft, RecordItem, Library } from './library'
const KnowledgeHealth = lazy(() => import('./KnowledgeHealthDialog'))
const KnowledgeHistory = lazy(() => import('./KnowledgeHistory'))
const names = {
  Agents: 'agent',
  Playbooks: 'playbook',
  Knowledge: 'reference',
  Automations: 'automation',
}
const descriptions = {
  Agents: 'Add colleagues for parallel work. Search by name, job title, role or expertise.',
  Playbooks: 'Reusable workflows for new sessions and automations.',
  Automations: 'Queue one-time or recurring playbooks for approval while the local service runs.',
  Knowledge: 'Import Markdown or text, compare revisions and attach references to sessions.',
}
export function LibraryView(props: Parameters<typeof Resources>[0]) {
  const { desk } = useProjectWork()
  if (
    props.kind === 'Knowledge' &&
    desk.data &&
    ['ProjectMemory', 'GlobalMemory', 'Skills', 'Experiment', 'Trials'].includes(desk.screen)
  )
    return <ProjectKnowledge agents={props.library.list('Agents')} />
  return <Resources key={props.kind + ':' + props.library.repo} {...props} />
}

type LibraryPanel =
  | { kind: 'preview' | 'history'; id: string }
  | { kind: 'edit' | 'delete'; item: RecordItem }
  | { kind: 'health' }
  | { kind: 'closed' }

function Resources({
  scheduleChange,
  tasks,
  show,
  kind,
  library,
  start,
}: {
  kind: Collection
  scheduleChange: (task: Task, action: import('./runHistory').ScheduleAction) => void
  tasks: Task[]
  show: (t: Task) => void
  library: Library
  start: (draft: Draft) => void
}) {
  const inheritedModel = useInheritedModel()
  const [panel, open] = useState<LibraryPanel>({ kind: 'closed' })
  const close = () => open({ kind: 'closed' })
  const inspect = (r?: RecordItem) => (r ? open({ kind: 'preview', id: r.id }) : close())
  const showHistory = (id: string) => open({ kind: 'history', id })
  const setEdit = (item: RecordItem) => open({ kind: 'edit', item })
  const preview = panel.kind === 'preview' && library.visible.find((r) => r.id === panel.id)
  const historyItem = panel.kind === 'history' && library.visible.find((r) => r.id === panel.id)
  const edit = (panel.kind === 'edit' || panel.kind === 'delete') && panel.item
  const [sort, sortBy] = useState('Recent')
  const [query, setQuery] = useState('')
  const Icon = { Agents: Bot, Playbooks: BookOpen, Knowledge: Database, Automations: Zap }[kind]
  const scopedTasks = tasks.filter((task) => task.repo === library.repo)
  const books = library.list('Playbooks')
  const agents = library.list('Agents')
  const missing = kind === 'Agents' ? missingSpecialists(library.data) : []
  const items = library
    .list(kind)
    .filter((r) =>
      [
        r.name,
        r.kind === 'Agents' ? agentRole(r) : '',
        r.jobTitle,
        r.expertise?.join(' '),
        r.body,
        r.profile,
        r.repo,
        r.cadence,
        r.kind === 'Automations' ? books.find((b) => b.id === r.body)?.name : '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
  if (sort === 'Name') items.sort((a, b) => a.name.localeCompare(b.name))
  if (sort === 'Dependencies')
    items.sort(
      (a, b) => consumers(b, library.visible).length - consumers(a, library.visible).length,
    )
  if (sort === 'Next run')
    items.sort((a, b) => (a.enabled ? a.next! : Infinity) - (b.enabled ? b.next! : Infinity))
  const book = (id: string) => books.find((b) => b.id === id)
  const auto = kind === 'Automations'
  function create(values: Partial<RecordItem> = {}) {
    const target = values.kind || kind
    if (target === 'Agents') return setEdit(colleague(library.data, values))
    const automation = target === 'Automations'
    setEdit({
      id: crypto.randomUUID(),
      kind: target,
      name: '',
      body: automation ? books[0]?.id || '' : '',
      profile: target === 'Playbooks' ? agents[0]?.name : undefined,
      cadence: automation ? 'Daily' : undefined,
      repo: library.repo,
      ...values,
    })
  }
  function run(item: RecordItem, title?: string) {
    if (item.kind === 'Agents') start({ profile: item.name, profileId: item.id, title })
    if (item.kind === 'Knowledge') start({ note: item.id, title })
    if (item.kind === 'Playbooks')
      start({ playbook: item.id, profile: item.profile, title: title || item.name })
    if (item.kind === 'Automations' && book(item.body))
      start({
        automationId: item.id,
        title: title || item.name,
        playbook: item.body,
        profile: book(item.body)?.profile,
      })
  }
  return (
    <WorkspacePage className="resource-page" data-collection={kind}>
      {kind === 'Knowledge' && <KnowledgeTabs />}
      <WorkspaceToolbar>
        <div className="library-context">
          <h2 className="flex items-center gap-2">
            {kind} <Badge variant="secondary">{items.length}</Badge>
          </h2>
          <p>{descriptions[kind]}</p>
        </div>
        <Input
          aria-label={'Search ' + kind.toLowerCase()}
          type="search"
          className="max-w-48"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={'Search ' + kind.toLowerCase() + '…'}
        />
        <div className="w-36">
          <Choice
            label="Sort library"
            options={[
              'Recent',
              'Name',
              ...(auto ? ['Next run'] : kind === 'Knowledge' ? [] : ['Dependencies']),
            ]}
            value={sort}
            onChange={sortBy}
          />
        </div>
        {kind === 'Knowledge' && (
          <Button variant="outline" onClick={() => open({ kind: 'health' })}>
            <BookOpen data-icon="inline-start" /> Health check
          </Button>
        )}
        {missing.length > 0 && (
          <Button
            variant="outline"
            title={'Add ' + missing.map((profile) => profile.jobTitle).join(', ')}
            onClick={() => {
              if (library.addSpecialists()) {
                setQuery('')
                toast.success(
                  'Added ' +
                    missing.length +
                    ' specialist' +
                    (missing.length === 1 ? '' : 's') +
                    '.',
                )
              }
            }}
          >
            Add missing specialists ({missing.length})
          </Button>
        )}
        <ResourceActions kind={kind} library={library} tasks={tasks} create={create} />
        <Button onClick={() => create()}>
          <Plus data-icon="inline-start" />
          New {names[kind]}
        </Button>
      </WorkspaceToolbar>
      <div className="library">
        {items.map((item) => {
          const sessions = relatedSessions(item, scopedTasks)
          const schedule = auto ? scheduleState(library.data, item, Date.now()) : undefined
          return (
            <Card
              key={item.id}
              data-model={kind === 'Agents' ? portrait(agentRole(item)) : undefined}
            >
              {kind === 'Agents' && (
                <div className="agent-studio">
                  <div className="studio-ring" />
                  <Portrait name={agentRole(item)} />
                  <span>{sessions.some((t) => t.following) ? 'Running' : 'Available'}</span>
                  <small>{consumers(item, library.visible).length} linked</small>
                </div>
              )}
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  {kind !== 'Agents' && <Icon />}
                  <button
                    type="button"
                    className="text-left hover:underline"
                    onClick={() => inspect(item)}
                  >
                    {item.name}
                  </button>
                  {kind === 'Agents' && <Badge variant="secondary">{agentRole(item)}</Badge>}
                </CardTitle>
                {kind === 'Agents' && item.jobTitle && (
                  <p className="text-sm font-medium [overflow-wrap:anywhere]">{item.jobTitle}</p>
                )}
                <CardDescription>
                  {auto
                    ? item.cadence
                    : kind === 'Agents'
                      ? (item.model || inheritedModel) +
                        ' · ' +
                        (item.effort || 'medium') +
                        ' effort'
                      : kind === 'Playbooks'
                        ? [item.profile, item.repo || 'All projects'].filter(Boolean).join(' · ')
                        : item.repo || 'All projects'}
                  {kind === 'Knowledge' && (
                    <Button
                      className="ml-1"
                      variant="ghost"
                      size="xs"
                      aria-label={
                        'v' +
                        ((item.history?.length || 0) + 1) +
                        ' · Version history for ' +
                        item.name
                      }
                      title="Version history"
                      onClick={() => showHistory(item.id)}
                    >
                      <History data-icon="inline-start" />v{(item.history?.length || 0) + 1}
                    </Button>
                  )}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1">
                {kind === 'Agents' && !!item.expertise?.length && (
                  <ul className="mb-3 flex flex-wrap gap-1" aria-label="Expertise">
                    {item.expertise.map((area, index) => (
                      <li
                        key={index}
                        className="max-w-full rounded-md bg-muted px-2 py-1 text-xs [overflow-wrap:anywhere]"
                      >
                        {area}
                      </li>
                    ))}
                  </ul>
                )}
                {auto ? (
                  <>
                    <strong>
                      {book(item.body)?.name || 'Missing playbook'} ·{' '}
                      {book(item.body)?.profile || 'Builder'}
                    </strong>
                    <p>
                      {schedule?.state === 'blocked'
                        ? schedule.reason
                        : item.enabled
                          ? 'Next ' + new Date(item.next!).toLocaleString()
                          : 'Schedule off'}
                    </p>
                  </>
                ) : (
                  <p className="line-clamp-5">{item.body}</p>
                )}
              </CardContent>
              <div className="resource-stats">
                <span>
                  {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
                </span>
                {sessions[0] ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    title={'Open ' + sessions[0].title}
                    onClick={() => show(sessions[0])}
                  >
                    <span className="truncate">{sessions[0].title}</span>
                  </Button>
                ) : (
                  <span>
                    {kind === 'Playbooks'
                      ? consumers(item, library.visible).length + ' schedules'
                      : auto
                        ? item.repo
                        : item.body.length.toLocaleString() + ' characters'}
                  </span>
                )}
              </div>
              <CardFooter className="flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={auto && (!book(item.body) || schedule?.state === 'blocked')}
                  onClick={() => run(item)}
                >
                  <Play data-icon="inline-start" />
                  {kind === 'Knowledge' ? 'Use in session' : auto ? 'Run now' : 'Start session'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => inspect(item)}>
                  Inspect
                </Button>
                <div className="flex-1" />
                {auto && (
                  <Switch
                    aria-label={'Enable ' + item.name}
                    disabled={!item.enabled && !book(item.body)}
                    checked={!!item.enabled}
                    onCheckedChange={(enabled) =>
                      library.save({
                        ...item,
                        enabled,
                        next: resumeTime(item, Date.now()),
                      })
                    }
                  />
                )}
                {kind === 'Agents' && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title={'Configure ' + item.name}
                    aria-label={'Configure ' + item.name}
                    onClick={() => {
                      setEdit(item)
                    }}
                  >
                    <Settings2 />
                  </Button>
                )}
                <ResourceMenu
                  item={item}
                  library={library}
                  create={create}
                  showHistory={showHistory}
                  setEdit={setEdit}
                  setDeleting={(deleting) => {
                    // ResourceMenu first selects the record, then requests deletion.
                    if (deleting)
                      open((previous) =>
                        previous.kind === 'edit' && previous.item.id === item.id
                          ? { kind: 'delete', item }
                          : previous,
                      )
                  }}
                />
              </CardFooter>
            </Card>
          )
        })}
      </div>
      {!items.length && auto && !query && books.length > 0 ? (
        <section className="preset-schedules">
          <div>
            <Zap />
            <h3>Schedule your first check</h3>
            <p>
              Choose a playbook for {library.repo}. Each run waits in your queue until you approve
              it.
            </p>
          </div>
          <div className="schedule-list">
            {books.map((book) => (
              <Button
                key={book.id}
                variant="outline"
                onClick={() =>
                  create({
                    name: ('Daily · ' + book.name).slice(0, 80),
                    body: book.id,
                    enabled: false,
                  })
                }
              >
                <Portrait
                  name={agentRole(agents.find((agent) => agent.name === book.profile) ?? book)}
                />
                <span>
                  <strong>{book.name}</strong>
                  <small>{book.profile || 'Builder'} · Daily</small>
                </span>
                <Plus />
              </Button>
            ))}
          </div>
        </section>
      ) : (
        !items.length && (
          <Empty>
            <EmptyTitle>No matching {kind.toLowerCase()}</EmptyTitle>
            {query && (
              <Button size="sm" variant="outline" onClick={() => setQuery('')}>
                Clear search
              </Button>
            )}
          </Empty>
        )
      )}
      {auto && !query && (
        <AutomationHistory
          scheduleChange={scheduleChange}
          tasks={scopedTasks}
          library={library}
          show={show}
          start={start}
        />
      )}
      {kind === 'Agents' && !query && <AgentWork tasks={tasks} show={show} />}
      {panel.kind === 'health' && (
        <Suspense fallback={null}>
          <KnowledgeHealth library={library} onClose={close} />
        </Suspense>
      )}
      {historyItem && (
        <Suspense fallback={null}>
          <KnowledgeHistory
            key={historyItem.id + '-' + (historyItem.history?.length || 0)}
            item={historyItem}
            library={library}
            onClose={close}
          />
        </Suspense>
      )}
      {preview && (
        <LibraryPreview
          key={preview.id}
          library={library}
          item={preview}
          onClose={() => inspect(undefined)}
          onSelect={inspect}
          tasks={relatedSessions(preview, scopedTasks)}
          show={(task) => {
            inspect(undefined)
            show(task)
          }}
          onRun={(draft) => {
            inspect(undefined)
            start(draft)
          }}
        />
      )}
      {edit && (
        <LibraryEditor
          initial={edit}
          library={library}
          deleting={panel.kind === 'delete'}
          noun={names[edit.kind]}
          onClose={close}
          onSaved={() => {
            if (edit.kind !== kind) toast.success('Saved to ' + edit.kind + '.')
            setQuery('')
            sortBy('Recent')
            close()
          }}
        />
      )}
    </WorkspacePage>
  )
}
