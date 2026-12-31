import { useState, useRef, useEffect } from 'react'
import { Input } from '@/components/ui/input'
import { Pencil, MessageSquareText, Trash2, Lightbulb, Heart, ListChecks } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Toolkits } from './Toolkits'
import { useProjectWork } from './ProjectWork'
import type { Experience as History, Memory } from '../../shared/production/learning'

export function Counts({ history }: { history: History }) {
  return (
    <ul className="grid gap-1 text-[13px]">
      {[...history.tools, ...history.flows].map(({ name, count }) => (
        <li key={name} className="flex items-center justify-between gap-3">
          <span>{name}</span>
          <span className="tabular-nums text-muted-foreground">
            {count} of {history.landed}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function Preferences({
  notes,
  shared,
  active = true,
}: {
  notes: Memory[]
  shared?: ReadonlySet<string>
  active?: boolean
}) {
  // Keep the editor mounted even if a refresh retires the saved note ID.
  const [editing, remember] = useState<Memory>()
  const missing = editing && !notes.some((note) => note.id === editing.id)
  const rows = missing ? [...notes, editing] : notes
  return (active ? rows : rows.filter((note) => note.id === editing?.id)).map((note) => (
    <MemoryRow
      key={note.id}
      note={note}
      shared={shared?.has(note.id)}
      missing={!!missing && editing.id === note.id}
      editing={editing}
      remember={remember}
    />
  ))
}

function MemoryRow({
  note,
  shared,
  missing,
  editing,
  remember,
}: {
  note: Memory
  shared?: boolean
  missing: boolean
  editing?: Memory
  remember: (note?: Memory) => void
}) {
  const { desk, run } = useProjectWork()
  const [draft, setDraft] = useState<{
    phase: 'editing' | 'saving' | 'failed'
    previous: string
    text: string
    scope: Memory['scope']
  }>()
  const row = useRef<HTMLDivElement>(null)
  const selected = desk.memoryId === note.id
  useEffect(() => {
    if (selected) row.current?.focus()
  }, [selected])
  const Icon = {
    idea: Lightbulb,
    preference: Heart,
    workflow: ListChecks,
    feedback: MessageSquareText,
  }[note.kind]
  if (draft) {
    const busy = draft.phase === 'saving'
    const changed = missing || draft.previous !== note.text
    const valid =
      draft.text.trim().length >= 3 &&
      (draft.text.trim() !== note.text || draft.scope !== note.scope)
    return (
      <form
        className="grid gap-2 border-t pt-3"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || changed || !valid) return
          setDraft({ ...draft, phase: 'saving' })
          const saved = await run({
            type: 'correctFeedback',
            id: note.id,
            previous: draft.previous,
            text: draft.text.trim(),
            scope: draft.scope,
          })
          if (saved) remember()
          setDraft(saved ? undefined : { ...draft, phase: 'failed' })
        }}
      >
        <label>
          Correct feedback
          <Input
            autoFocus
            required
            value={draft.text}
            maxLength={300}
            disabled={busy}
            onChange={(e) => setDraft({ ...draft, phase: 'editing', text: e.target.value })}
          />
        </label>
        {note.scope === 'project' && (
          <label className="prod-check prod-consent">
            <input
              type="checkbox"
              disabled={busy}
              checked={draft.scope === 'personal'}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  scope: e.target.checked ? 'personal' : 'project',
                  phase: 'editing',
                })
              }
            />
            Use across projects
          </label>
        )}
        {changed ? (
          <p role="alert">This note changed or was removed. Copy your edits before cancelling.</p>
        ) : (
          draft.phase === 'failed' && (
            <p role="alert">{desk.error || 'Could not save your feedback. Please try again.'}</p>
          )
        )}
        <div className="flex flex-wrap justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={() => {
              remember()
              setDraft(undefined)
            }}
          >
            Cancel
          </Button>
          <Button size="xs" disabled={busy || changed || !valid}>
            Save feedback
          </Button>
        </div>
      </form>
    )
  }
  return (
    <div
      ref={row}
      tabIndex={selected ? -1 : undefined}
      className="flex min-w-0 scroll-my-12 items-center gap-2 border-t pt-2 focus:rounded-md focus:outline-2 focus:outline-offset-4 focus:outline-primary"
      data-memory-note={note.id}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 wrap-anywhere">
        <small className="text-muted-foreground">
          {shared === undefined ? (
            <>
              {note.scope === 'personal' ? 'Across projects' : 'This project'} · {note.kind}
            </>
          ) : (
            <>
              <span className="capitalize">{note.kind}</span>
              {!shared && ' · Saved only'}
            </>
          )}
        </small>
        <p className="text-foreground">{note.text}</p>
      </div>
      {note.kind === 'feedback' && (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={'Edit feedback ' + note.text}
          title="Edit feedback"
          disabled={!!editing}
          onClick={() => {
            remember(note)
            setDraft({ phase: 'editing', previous: note.text, text: note.text, scope: note.scope })
          }}
        >
          <Pencil />
        </Button>
      )}
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={'Forget ' + note.text}
        title="Forget"
        onClick={() => run({ type: 'forget', id: note.id })}
      >
        <Trash2 />
      </Button>
    </div>
  )
}

export function Experience() {
  const { desk } = useProjectWork()
  const history = desk.data?.experience
  if (!history) return <p role="status">Local memory unavailable.</p>
  const { preferences, stacks, stack, landed } = history
  return (
    <section aria-label="Team memory" className="grid min-w-0 gap-3 rounded-xl border p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Team memory</h3>
        <small className="text-muted-foreground">On this device</small>
      </div>
      <p className="text-muted-foreground">
        In Team, “This feels too crowded” stays in this project. “I always want inline validation”
        applies across projects. For a workflow, say “Remember this workflow: test the API first.”
      </p>
      <Preferences key={desk.project} notes={preferences} />
      <Toolkits key={desk.project} kits={history.toolkits ?? []} />
      <div className="grid gap-2 border-t pt-3">
        <strong className="font-medium">Experience across projects</strong>
        <p className="text-xs text-muted-foreground">
          {stack.length ? 'Detected ' + stack.join(', ') + ' · ' : ''}
          {landed
            ? landed +
              ' verified local ' +
              (landed === 1 ? 'merge' : 'merges') +
              '. A change can use several stacks.'
            : 'Tool and workflow history appears after a verified merge.'}
        </p>
        {stacks.map((group) => (
          <details key={group.name}>
            <summary className="cursor-pointer py-1">
              {group.name} {stack.includes(group.name) ? ' · In this project' : ''} · {group.landed}{' '}
              {group.landed === 1 ? 'change' : 'changes'}
            </summary>
            <Counts history={group} />
          </details>
        ))}
        {landed > 0 && (
          <details open={!stacks.length}>
            <summary className="cursor-pointer py-1">All projects</summary>
            <Counts history={history} />
          </details>
        )}
      </div>
    </section>
  )
}
