import { useState } from 'react'
import { ArrowUpRight, MessageSquare, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MarkdownEditor, TicketMarkdown } from './TicketMarkdown'
import { NativeSelect } from '@/components/ui/native-select'
import { columns, kinds, priorities, type Board, type Issue } from '../../shared/board'
import { Dialog } from '../ui'
import { useProjectWork } from '../production/ProjectWork'
import { agentRole } from '../tasks/identity'
import { useBoard } from './useBoard'
import { stages } from './stages'

function draft(item: Partial<Issue>) {
  return {
    title: item.title ?? '',
    description: item.description ?? '',
    kind: item.kind ?? 'task',
    priority: item.priority ?? 'medium',
    column: item.column ?? 'backlog',
    blocked: item.blocked ?? '',
    points: item.points?.toString() ?? '',
    sprint: item.sprint ?? '',
    epic: item.epic ?? '',
    assignee: item.assignee ?? '',
  }
}
type Draft = ReturnType<typeof draft>
function Activity({
  issue,
  text,
  write,
}: {
  issue: Issue
  text: string
  write: (message: string) => void
}) {
  const { submit, busy } = useBoard()
  return (
    <section className="kb-activity">
      <h3>Activity</h3>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (text.trim() && !busy && (await submit({ type: 'comment', id: issue.id, text })))
            write('')
        }}
      >
        <fieldset disabled={busy}>
          <MarkdownEditor
            value={text}
            change={write}
            label="Comment"
            compact
            limit={2000}
            placeholder="Add a comment…"
          />
        </fieldset>
        <Button variant="secondary" aria-label="Post comment" disabled={!text.trim() || busy}>
          <Send />
        </Button>
      </form>
      {issue.history
        .slice()
        .reverse()
        .map((item, index) => (
          <div key={index}>
            <strong>{item.actor}</strong>{' '}
            <time dateTime={new Date(item.at).toISOString()}>
              {new Date(item.at).toLocaleString()}
            </time>
            {item.comment ? <TicketMarkdown text={item.text} /> : <p>{item.text}</p>}
          </div>
        ))}
    </section>
  )
}

export function IssueDialog({
  issue,
  board,
  defaults,
  close,
  created,
}: {
  issue?: Issue
  board: Board
  defaults?: Partial<Issue>
  close: () => void
  created?: () => void
}) {
  const { submit, busy, agents, discuss, error } = useBoard()
  const { openTicket, desk } = useProjectWork()
  const linked = issue?.ticket ? desk.data?.tickets.find((t) => t.id === issue.ticket) : undefined
  const [initial, reset] = useState(() => draft(issue ?? defaults ?? {}))
  const [fields, set] = useState(initial)
  const current = draft(issue ?? defaults ?? {})
  const [mode, changeMode] = useState<'editing' | 'discard'>('editing')
  const [text, write] = useState('')
  const changed = (key: keyof Draft) => fields[key] !== initial[key]
  const keys = Object.keys(initial) as (keyof Draft)[]
  const dirty = keys.some(changed)
  const pending = dirty || !!text.trim()
  const stale = !!issue && keys.some((key) => initial[key] !== current[key])
  const closed = board.sprints.some((s) => s.id === fields.sprint && s.phase === 'closed')
  const done = fields.column === 'done'
  const invalid = !fields.title.trim() || (done && !!fields.blocked.trim()) || (closed && !done)
  const available = agents.filter((a) => !issue?.ticket || agentRole(a) === 'Builder')
  function bind(name: keyof Draft) {
    return {
      value: fields[name],
      onChange: (e: { target: { value: string } }) => set({ ...fields, [name]: e.target.value }),
    }
  }
  async function save() {
    if (busy || stale || invalid || text.trim()) return
    const values = {
      ...fields,
      title: fields.title.trim(),
      description: fields.description,
      blocked: fields.blocked.trim() || undefined,
      assignee: fields.assignee || undefined,
      sprint: fields.sprint || undefined,
      epic: fields.epic || undefined,
      points: fields.points !== '' ? Number(fields.points) : undefined,
    }
    if (!issue) {
      if (await submit({ type: 'create', ...values })) created?.()
      return
    }
    const changes = Object.fromEntries(
      keys.filter(changed).map((key) => [key, values[key] ?? null]),
    )
    if (dirty && (await submit({ type: 'update', id: issue.id, changes }))) close()
  }
  function dismiss() {
    if (busy) return
    if (pending) changeMode('discard')
    else close()
  }
  return (
    <Dialog wide title={issue ? issue.id : 'New issue'} close={dismiss}>
      <div className="kb-editor">
        {mode === 'discard' && (
          <div className="kb-error" role="alert">
            Discard unsaved changes?
            <Button size="xs" onClick={close}>
              Discard
            </Button>
            <Button size="xs" variant="ghost" onClick={() => changeMode('editing')}>
              Keep editing
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="kb-error">
            {error}
          </p>
        )}
        {stale && (
          <div className="kb-error" role="alert">
            This issue changed. Reload to replace your draft with the latest version.
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                reset(current)
                set(current)
              }}
            >
              Reload issue
            </Button>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <fieldset disabled={busy}>
            <Input
              aria-label="Issue title"
              placeholder="Issue title"
              required
              maxLength={200}
              {...bind('title')}
            />
            <MarkdownEditor
              value={fields.description}
              change={(description) => set({ ...fields, description })}
              preview={!!issue}
            />
            {issue?.deliveryChanges?.length ? (
              <section className="grid min-w-0 gap-2 border-l-2 pl-3">
                <h3 className="text-sm font-medium">Agreed in Team</h3>
                {issue.deliveryChanges.map(({ question, answer }, index) => (
                  <div className="min-w-0" key={index}>
                    <p>{question}</p>
                    <TicketMarkdown text={answer} />
                  </div>
                ))}
              </section>
            ) : null}
            {linked?.acceptance && (
              <section className="grid gap-1 border-l-2 pl-3">
                <h3 className="text-sm font-medium">QA for {linked.title}</h3>
                <p>{linked.acceptance.summary}</p>
              </section>
            )}
            <div className="kb-fields">
              <label>
                Status
                <NativeSelect aria-label="Status" {...bind('column')} disabled={!!issue?.ticket}>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {stages[c]}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label>
                Assignee
                <NativeSelect aria-label="Assignee" {...bind('assignee')}>
                  <option value="">Unassigned</option>
                  {fields.assignee && !available.some((a) => a.id === fields.assignee) && (
                    <option value={fields.assignee} disabled>
                      {fields.assignee} · unavailable
                    </option>
                  )}
                  {available.map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.name} · {a.jobTitle || agentRole(a)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label>
                Priority
                <NativeSelect aria-label="Priority" {...bind('priority')}>
                  {priorities.map((p) => (
                    <option key={p} value={p}>
                      {p[0].toUpperCase() + p.slice(1)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label>
                Type
                <NativeSelect aria-label="Type" {...bind('kind')}>
                  {kinds.map((k) => (
                    <option key={k} value={k}>
                      {k[0].toUpperCase() + k.slice(1)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label>
                Epic
                <NativeSelect aria-label="Epic" {...bind('epic')}>
                  <option value="">No epic</option>
                  {board.epics.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label>
                Sprint
                <NativeSelect aria-label="Sprint" {...bind('sprint')}>
                  <option value="">No sprint</option>
                  {board.sprints
                    .filter((s) => s.phase !== 'closed' || s.id === issue?.sprint)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} · {s.phase}
                      </option>
                    ))}
                </NativeSelect>
              </label>
              <label>
                Points
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  placeholder="—"
                  {...bind('points')}
                />
              </label>
              <label className="kb-block-input">
                Blocker
                <Input maxLength={500} placeholder="What’s holding this up?" {...bind('blocked')} />
              </label>
            </div>
            {done && fields.blocked.trim() && (
              <p role="alert" className="kb-error">
                Clear the blocker before marking this issue done.
              </p>
            )}
            {closed && !done && (
              <p role="alert" className="kb-error">
                Choose an open sprint or no sprint to reopen this issue.
              </p>
            )}
            {issue?.ticket && (
              <p>
                The linked goal controls status. Only builders can own delivery.{' '}
                {linked?.boardSnapshot && !done
                  ? 'Changing the title or description holds the merge until the team checks the revised brief.'
                  : 'Use Team to request changes to the work.'}
              </p>
            )}
            {issue?.deliveryBlock && <p className="kb-error">{issue.deliveryBlock}</p>}
            {issue && !issue.ticket && (
              <p>Discuss in Team opens an editable draft. Nothing is sent until you post.</p>
            )}
            {text.trim() && dirty && <p>Post or clear your comment before saving.</p>}
            <div className="kb-buttons">
              {issue && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    disabled={pending || stale}
                    onClick={() => {
                      close()
                      discuss(issue)
                    }}
                  >
                    <MessageSquare />
                    Discuss in Team
                  </Button>
                  {issue.ticket && (
                    <Button
                      variant="outline"
                      type="button"
                      size="sm"
                      disabled={pending}
                      onClick={() => {
                        close()
                        openTicket(issue.ticket!)
                      }}
                    >
                      Open goal
                      <ArrowUpRight />
                    </Button>
                  )}
                </>
              )}
              <Button
                className="ml-auto"
                size="sm"
                disabled={!!text.trim() || invalid || stale || (!!issue && !dirty)}
              >
                {issue ? 'Save changes' : 'Create issue'}
              </Button>
            </div>
          </fieldset>
        </form>
        {issue && <Activity issue={issue} text={text} write={write} />}
      </div>
    </Dialog>
  )
}
