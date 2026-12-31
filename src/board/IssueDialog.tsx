import { workLink } from '../team/workLinks'
import { copy } from '../transcript/copy'
import { Link2 } from 'lucide-react'
import { useId, useState } from 'react'
import { ArrowUpRight, MessageSquare, CircleCheck, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MarkdownEditor, TicketMarkdown } from './TicketMarkdown'
import { NativeSelect } from '@/components/ui/native-select'
import {
  columns,
  kinds,
  priorities,
  issueBlockers,
  type Board,
  type Issue,
} from '../../shared/board'
import { Dialog } from '../ui'
import { hasTeamSession } from '../tasks/teamSessions'
import { useProjectWork } from '../production/ProjectWork'
import { agentRole } from '../tasks/identity'
import { useBoard } from './useBoard'
import { IssueLabels } from './IssueLabels'
import { IssueLinks } from './IssueLinks'
import { IssueActivity, type CommentDraft } from './IssueActivity'
import './issue-detail.css'
import { stages } from './stages'

function draft(item: Partial<Issue>) {
  return {
    labels: item.labels ?? [],
    milestone: item.milestone ?? '',
    parent: item.parent ?? '',
    blockedBy: item.blockedBy ?? [],
    due: item.due ?? '',
    resolution: item.resolution ?? 'completed',
    duplicateOf: item.duplicateOf ?? '',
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
export function IssueDialog({
  issue,
  board,
  defaults,
  close,
  created,
  createChild,
}: {
  issue?: Issue
  board: Board
  defaults?: Partial<Issue>
  close: () => void
  created?: () => void
  createChild?: (parent: Issue) => void
}) {
  const { submit, busy, agents, discuss, error, refresh } = useBoard()
  const { openTicket, openSession, desk, linkScope } = useProjectWork()
  const linked = issue?.ticket ? desk.data?.tickets.find((t) => t.id === issue.ticket) : undefined
  const [initial, reset] = useState(() => draft(issue ?? defaults ?? {}))
  const [fields, set] = useState(initial)
  const current = draft(issue ?? defaults ?? {})
  const [mode, changeMode] = useState<'editing' | 'discard'>('editing')
  const [comment, write] = useState<CommentDraft>({ kind: 'new', text: '' })
  const [attempted, attempt] = useState(false)
  const [entry, enterLabel] = useState('')
  const form = useId()
  const milestones = useId()
  const labels =
    entry.trim() &&
    !fields.labels.some((label) => label.toLowerCase() === entry.trim().toLowerCase())
      ? [...fields.labels, entry.trim()]
      : fields.labels
  const changed = (key: keyof Draft) =>
    JSON.stringify(key === 'labels' ? labels : fields[key]) !== JSON.stringify(initial[key])
  const keys = Object.keys(initial) as (keyof Draft)[]
  const dirty = keys.some(changed)
  const commenting = comment.kind === 'edit' || !!comment.text.trim()
  const pending = dirty || commenting || !!entry.trim()
  const stale = !!issue && JSON.stringify(initial) !== JSON.stringify(current)
  const closed = board.sprints.some((s) => s.id === fields.sprint && s.phase === 'closed')
  const done = fields.column === 'done'
  const duplicate = done && fields.resolution === 'duplicate'
  const others = board.issues.filter((other) => other.id !== issue?.id)
  const unresolved = issueBlockers(board, fields)
  const dependencyHold =
    !!unresolved.length &&
    ((fields.column === 'doing' && issue?.column !== 'doing') ||
      (done &&
        fields.resolution === 'completed' &&
        (issue?.column !== 'done' || issue.resolution !== 'completed' || changed('blockedBy'))))
  const invalid =
    dependencyHold ||
    (duplicate && !fields.duplicateOf) ||
    !fields.title.trim() ||
    (done && !!fields.blocked.trim()) ||
    (closed && !done)
  const available = agents.filter((a) => !issue?.ticket || agentRole(a) === 'Builder')
  function status(column: Issue['column']) {
    set({
      ...fields,
      column,
      resolution: column === 'done' ? fields.resolution : 'completed',
      duplicateOf: column === 'done' ? fields.duplicateOf : '',
    })
  }
  function bind(name: Exclude<keyof Draft, 'labels' | 'blockedBy'>) {
    return {
      value: fields[name],
      onChange: (e: { target: { value: string } }) => set({ ...fields, [name]: e.target.value }),
    }
  }
  async function save() {
    if (mode !== 'editing' || busy || stale || invalid || commenting) return
    const values = {
      ...fields,
      labels: labels.length ? labels : undefined,
      milestone: fields.milestone.trim() || undefined,
      due: fields.due || undefined,
      blockedBy: fields.blockedBy.length ? fields.blockedBy : undefined,
      parent: fields.parent || undefined,
      resolution: done ? fields.resolution : undefined,
      duplicateOf: duplicate ? fields.duplicateOf : undefined,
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
    if (mode === 'discard') changeMode('editing')
    else if (pending) changeMode('discard')
    else close()
  }
  return (
    <Dialog wide title={issue ? issue.id : 'New issue'} close={dismiss}>
      <div className="kb-editor issue-editor" onSubmitCapture={() => attempt(true)}>
        {mode === 'discard' && (
          <div className="kb-error" role="alert">
            Discard unsaved changes?
            <Button size="xs" onClick={close}>
              Discard
            </Button>
            <Button size="xs" variant="ghost" autoFocus onClick={() => changeMode('editing')}>
              Keep editing
            </Button>
          </div>
        )}
        {attempted && error && !stale && mode === 'editing' && (
          <p role="alert" className="kb-error">
            {error}
            <Button size="xs" variant="ghost" disabled={busy} onClick={refresh}>
              Refresh board
            </Button>
          </p>
        )}
        {stale && mode === 'editing' && (
          <div className="kb-error" role="alert">
            This issue changed. Reload to replace your draft with the latest version.
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                attempt(false)
                enterLabel('')
                reset(current)
                set(current)
              }}
            >
              Reload issue
            </Button>
          </div>
        )}
        <div className="issue-layout" inert={mode === 'discard'}>
          <form
            id={form}
            className="issue-main"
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
              <IssueLinks
                board={board}
                issue={issue}
                parent={fields.parent}
                blockedBy={fields.blockedBy}
                duplicateOf={duplicate ? fields.duplicateOf : ''}
                pending={pending || stale}
                change={(blockedBy) => set({ ...fields, blockedBy })}
                createChild={createChild}
              />
              {issue?.deliveryBlock && <p className="kb-error">{issue.deliveryBlock}</p>}
              {issue?.ticket && (
                <p>
                  The linked goal controls status. Only builders can own delivery.{' '}
                  {linked?.boardSnapshot && !done
                    ? 'Changing the title or description holds the merge until the team checks the revised brief.'
                    : 'Use Team to request changes to the work.'}
                </p>
              )}
            </fieldset>
          </form>
          <fieldset className="issue-meta" disabled={busy}>
            <div className="kb-fields">
              <label>
                Status
                <NativeSelect
                  aria-label="Status"
                  value={fields.column}
                  onChange={(e) => status(e.target.value as Issue['column'])}
                  disabled={!!issue?.ticket}
                >
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {stages[c]}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              {done && (
                <label className="issue-wide">
                  Close reason
                  <NativeSelect
                    aria-label="Close reason"
                    disabled={!!issue?.ticket}
                    value={fields.resolution}
                    onChange={(e) =>
                      set({
                        ...fields,
                        resolution: e.target.value as Draft['resolution'],
                        duplicateOf: '',
                      })
                    }
                  >
                    <option value="completed">Completed</option>
                    <option value="not-planned">Not planned</option>
                    <option value="duplicate" disabled={!others.length}>
                      Duplicate
                    </option>
                  </NativeSelect>
                </label>
              )}
              {duplicate && (
                <label className="issue-wide">
                  Original issue
                  <NativeSelect
                    aria-label="Original issue"
                    disabled={!!issue?.ticket}
                    {...bind('duplicateOf')}
                  >
                    <option value="">Choose issue</option>
                    {others.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.id} · {i.title}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              )}
              <label className="issue-wide">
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
              <div className="issue-wide">
                <IssueLabels
                  labels={fields.labels}
                  entry={entry}
                  options={[...new Set(board.issues.flatMap((i) => i.labels ?? []))]}
                  change={(labels, value) => {
                    set({ ...fields, labels })
                    enterLabel(value)
                  }}
                />
              </div>
              <label className="issue-wide">
                Milestone
                <Input
                  list={milestones}
                  placeholder="No milestone"
                  maxLength={100}
                  {...bind('milestone')}
                />
                <datalist id={milestones}>
                  {[...new Set(board.issues.map((i) => i.milestone).filter(Boolean))].map(
                    (name) => (
                      <option key={name} value={name} />
                    ),
                  )}
                </datalist>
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
                  form={form}
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  placeholder="—"
                  {...bind('points')}
                />
              </label>
              <label>
                Due date
                <Input type="date" form={form} {...bind('due')} />
              </label>
              <label className="issue-wide">
                Parent issue
                <NativeSelect aria-label="Parent issue" {...bind('parent')}>
                  <option value="">No parent</option>
                  {others.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.id} · {i.title}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label className="issue-wide">
                Blocker
                <Input maxLength={500} placeholder="What’s holding this up?" {...bind('blocked')} />
              </label>
            </div>
          </fieldset>
          <fieldset className="issue-actions" disabled={busy}>
            {dependencyHold && (
              <p className="kb-error" role="alert">
                Resolve {unresolved.map((i) => i.id).join(', ')} before{' '}
                {done ? 'marking this completed' : 'starting work'}.
              </p>
            )}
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
            {issue && !issue.ticket && (
              <p>
                {fields.column !== initial.column && (done || issue.column === 'done')
                  ? done
                    ? 'Save changes to close this issue.'
                    : 'Save changes to reopen this issue.'
                  : 'Discuss in Team opens a draft for you to review before posting.'}
              </p>
            )}
            {commenting && dirty && <p>Finish your comment before saving.</p>}
            {!issue && !done && (
              <p>The manager will triage this in #general. Work starts after you confirm.</p>
            )}
            <div className="kb-buttons">
              {issue && desk.project && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  type="button"
                  aria-label="Copy issue link"
                  title="Copy Team link"
                  onClick={() => copy(workLink(linkScope(desk.project!), issue.id))}
                >
                  <Link2 />
                </Button>
              )}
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
                        if (hasTeamSession(linked)) openSession(issue.ticket!)
                        else openTicket(issue.ticket!)
                      }}
                    >
                      {hasTeamSession(linked) ? 'Open session' : 'Open goal'}
                      <ArrowUpRight />
                    </Button>
                  )}
                </>
              )}
              {issue && !issue.ticket && (
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  disabled={stale}
                  onClick={(e) => {
                    const side = e.currentTarget
                      .closest('.issue-layout')
                      ?.querySelector('.issue-meta')
                    status(done ? 'ready' : 'done')
                    requestAnimationFrame(() =>
                      side
                        ?.querySelector<HTMLSelectElement>(
                          done ? '[aria-label="Status"]' : '[aria-label="Close reason"]',
                        )
                        ?.focus(),
                    )
                  }}
                >
                  {done ? <Undo2 /> : <CircleCheck />}
                  {done ? 'Reopen issue' : 'Close issue'}
                </Button>
              )}
              <Button
                form={form}
                type="submit"
                className="ml-auto"
                size="sm"
                disabled={commenting || invalid || stale || (!!issue && !dirty)}
              >
                {issue ? 'Save changes' : 'Create issue'}
              </Button>
            </div>
          </fieldset>
          {issue && <IssueActivity issue={issue} draft={comment} write={write} />}
        </div>
      </div>
    </Dialog>
  )
}
