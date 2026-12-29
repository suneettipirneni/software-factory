import { sessionCode } from '../../shared/sessionCode.ts'
import type { useFriction } from './useFriction'
import { resolveAgent } from '../../shared/pipelines'
import { WorkspacePage, WorkspaceToolbar } from '@/components/ui/workspace'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { ArrowRight, ClipboardCheck } from 'lucide-react'
import { Choice } from '../ui'
import { Input } from '@/components/ui/input'
import { FrictionReport } from './FrictionReport'
import { availableOwners, linkedTask, priorities, followUp, ownerFor } from './frictionState'
import './frictionReport.css'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Task } from '../tasks/types'
import type { useTasks } from '../tasks/useTasks'
import type { Library } from './library'
import type { Issue } from '../../shared/contracts'
type Props = {
  issues: ReturnType<typeof useFriction>
  target: string
  store: ReturnType<typeof useTasks>
  show: (t: Task) => void
  library: Library
}
const statuses = ['Open', 'Resolved'] as const

export function Friction(props: Props) {
  return <FrictionLog key={JSON.stringify([props.issues.scope, props.target])} {...props} />
}
function FrictionLog({ issues, target, store, show, library }: Props) {
  const [text, set] = useState('')
  const [tab, filter] = useState(
    issues.items.find((i) => i.id === issues.focus)?.done ? 'Resolved' : 'Open',
  )
  const { draft, save } = issues
  const origin = issues.source
  const source =
    origin && (issues.scope === 'All projects' || origin.repo === issues.scope)
      ? linkedTask(store.tasks, origin.repo, origin.id)
      : undefined
  const project = source?.repo || target
  const [expanded, expand] = useState(false)
  const details = !!source || !issues.items.length || expanded || !!text
  const [query, search] = useState('')
  const [priority, rank] = useState<NonNullable<Issue['priority']>>('Normal')
  const agents = availableOwners(library.data, project)
  const [selected, assign] = useState<string>()
  const owner = (selected ? agents.find((a) => a.id === selected) : resolveAgent(agents, 'Builder'))
    ?.name
  const rows = issues.items
    .filter(
      (i) =>
        i.done === (tab === 'Resolved') &&
        (!query.trim() ||
          [
            i.body,
            ownerFor(i, followUp(i, store.tasks), availableOwners(library.data, i.repo))?.name,
            i.priority || 'Normal',
            i.repo,
            i.resolution,
            i.notice?.reporter,
            i.source && sessionCode(i.source),
            i.fix && sessionCode(i.fix),
          ]
            .join(' ')
            .toLowerCase()
            .includes(query.trim().toLowerCase())),
    )
    .sort(
      (a, b) =>
        Number(b.id === issues.focus) - Number(a.id === issues.focus) ||
        priorities.indexOf(a.priority || 'Normal') - priorities.indexOf(b.priority || 'Normal'),
    )
  const results = (
    <>
      {issues.retrying && <p role="status">Agent notices unavailable. Retrying…</p>}
      {rows.map((item) => (
        <FrictionReport
          key={item.id}
          onReopen={() => {
            issues.highlight(item.id)
            filter('Open')
          }}
          item={item}
          issues={issues}
          store={store}
          show={show}
          library={library}
        />
      ))}
      {!rows.length && (
        <section className="empty-issues">
          <ClipboardCheck />
          <h3>No {tab.toLowerCase()} reports</h3>
          {query ? (
            <Button variant="outline" onClick={() => search('')}>
              Clear search
            </Button>
          ) : (
            <>
              <p>
                Log a blocker here or link it from a session. Queue a fix and save the resolution to
                project knowledge.
              </p>
              {store.tasks
                .filter((t) => t.repo === target && t.outcome === 'failed')
                .slice(0, 3)
                .map((t) => (
                  <Button
                    key={t.id}
                    variant="ghost"
                    onClick={() => {
                      assign(undefined)
                      draft(t)
                      set('Investigate failure in ' + sessionCode(t.id) + ' · ' + t.title)
                    }}
                  >
                    Link {sessionCode(t.id)} <ArrowRight />
                  </Button>
                ))}
            </>
          )}
        </section>
      )}
    </>
  )
  return (
    <WorkspacePage className="ops friction-log">
      <WorkspaceToolbar>
        <h2>Friction log</h2>
        <Input
          type="search"
          aria-label="Search friction"
          value={query}
          placeholder="Search issues, priorities or owners…"
          onChange={(e) => search(e.target.value)}
        />
      </WorkspaceToolbar>
      {(!issues.items.length || source || tab === 'Open') && (
        <form
          className="friction-entry"
          onSubmit={(e) => {
            e.preventDefault()
            if (!text.trim() || !owner) return
            save({
              id: crypto.randomUUID(),
              source: source?.id,
              repo: source?.repo || target,
              body: text.trim(),
              done: false,
              priority,
              owner,
            })
            set('')
            expand(false)
            assign(undefined)
            rank('Normal')
            filter('Open')
            search('')
            draft(undefined)
          }}
        >
          {source && (
            <strong>
              {sessionCode(source.id)} · {source.title}
            </strong>
          )}
          <Textarea
            aria-label="Friction"
            rows={details ? 2 : 1}
            onFocus={() => expand(true)}
            placeholder={'Log a blocker for ' + project + '…'}
            value={text}
            onChange={(e) => set(e.target.value)}
          />
          <Collapsible open={details}>
            <CollapsibleContent>
              <div className="triage">
                <Choice
                  label="Priority"
                  value={priority}
                  options={[...priorities]}
                  onChange={(v) => rank(v as typeof priority)}
                />
                <Choice
                  label="Assign follow-up"
                  value={owner || ''}
                  options={agents.map((a) => a.name)}
                  onChange={(name) => assign(agents.find((a) => a.name === name)?.id)}
                />
                <small>{project}</small>
                {issues.items.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      set('')
                      draft(undefined)
                      expand(false)
                      assign(undefined)
                      rank('Normal')
                    }}
                  >
                    Cancel
                  </Button>
                )}
                <Button disabled={!text.trim() || !owner}>Log friction</Button>
              </div>
              {source && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    assign(undefined)
                    draft(undefined)
                  }}
                >
                  Unlink session
                </Button>
              )}
            </CollapsibleContent>
          </Collapsible>
        </form>
      )}
      <Tabs value={tab} onValueChange={filter} className="min-w-0 gap-[inherit]">
        <TabsList aria-label="Friction status">
          {statuses.map((status) => (
            <TabsTrigger key={status} value={status}>
              {status}
            </TabsTrigger>
          ))}
        </TabsList>
        {statuses.map((status) => (
          <TabsContent
            key={status}
            value={status}
            className="min-w-0 flex-none flex-col gap-[inherit] data-[state=active]:flex focus-visible:ring-2 focus-visible:ring-ring"
          >
            {tab === status && results}
          </TabsContent>
        ))}
      </Tabs>
    </WorkspacePage>
  )
}
