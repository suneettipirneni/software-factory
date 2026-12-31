import { useState } from 'react'
import { CalendarDays, Layers, Plus, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MarkdownEditor, TicketMarkdown } from './TicketMarkdown'
import { Dialog } from '../ui'
import { useBoard } from './useBoard'
import type { Board, Sprint, Epic } from '../../shared/board'

type Plan =
  | { mode: 'list' }
  | { mode: 'sprint'; original?: Sprint }
  | { mode: 'epic'; original?: Epic }
  | { mode: 'finish'; id: string }
export function Planning({
  board,
  show,
  close,
}: {
  board: Board
  show: (filter: { sprint: string } | { epic: string }) => void
  close: () => void
}) {
  const { submit, error, busy } = useBoard()
  const [state, change] = useState<Plan>({ mode: 'list' })
  const active = board.sprints.find((s) => s.phase === 'active')
  const sprint = state.mode === 'sprint'
  const [details, write] = useState('')
  const original = sprint || state.mode === 'epic' ? state.original : undefined
  const stale =
    original &&
    JSON.stringify(original) !==
      JSON.stringify((sprint ? board.sprints : board.epics).find((item) => item.id === original.id))
  function back() {
    write('')
    change({ mode: 'list' })
  }
  return (
    <Dialog
      wide
      title={
        original
          ? 'Edit ' + state.mode
          : sprint
            ? 'Plan sprint'
            : state.mode === 'epic'
              ? 'New epic'
              : 'Planning'
      }
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="kb-plan">
        {error && (
          <p className="kb-error" role="alert">
            {error}
          </p>
        )}
        {state.mode === 'epic' || sprint ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (busy || stale) return
              const data = new FormData(e.currentTarget)
              const title = String(data.get('title')).trim()
              if (!title) return
              const ends = String(data.get('ends') || '') || undefined
              const saved = sprint
                ? await submit(
                    original
                      ? { type: 'editSprint', id: original.id, title, goal: details, ends }
                      : { type: 'sprint', title, goal: details, ends },
                  )
                : await submit(
                    original
                      ? { type: 'editEpic', id: original.id, title, description: details }
                      : { type: 'epic', title, description: details },
                  )
              if (saved) back()
            }}
          >
            <fieldset disabled={busy}>
              <label>
                {sprint ? 'Sprint name' : 'Epic name'}
                <Input
                  defaultValue={original?.title}
                  name="title"
                  required
                  maxLength={200}
                  pattern=".*\S.*"
                />
              </label>
              <MarkdownEditor
                label={sprint ? 'Sprint goal' : 'Description'}
                value={details}
                change={write}
                limit={sprint ? 1000 : 6000}
                placeholder={sprint ? 'What should the team deliver?' : 'Describe this epic…'}
              />
              {stale && (
                <p className="kb-error" role="alert">
                  This {state.mode} changed. Copy your draft and reopen it before editing.
                </p>
              )}
              {sprint && (
                <label>
                  End date
                  <Input defaultValue={state.original?.ends} name="ends" type="date" />
                </label>
              )}
              <div className="kb-buttons">
                <Button type="button" variant="ghost" onClick={back}>
                  Back
                </Button>
                <Button disabled={stale}>
                  {original ? 'Save changes' : sprint ? 'Create sprint' : 'Create epic'}
                </Button>
              </div>
            </fieldset>
          </form>
        ) : (
          <>
            <div className="kb-plan-head">
              <CalendarDays size={16} />
              <h3>Sprints</h3>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => change({ mode: 'sprint' })}
              >
                <Plus />
                Plan sprint
              </Button>
            </div>
            {!board.sprints.length && <p>Set a goal and group issues into a time window.</p>}
            {board.sprints.map((s) => {
              const rows = board.issues.filter((i) => i.sprint === s.id)
              const done = rows.filter((i) => i.column === 'done')
              const points = rows.reduce((n, i) => n + (i.points ?? 0), 0)
              const finished = done.reduce((n, i) => n + (i.points ?? 0), 0)
              return (
                <div className="kb-plan-item" key={s.id}>
                  <div>
                    <button onClick={() => show({ sprint: s.id })} title="Filter board by sprint">
                      {s.title}
                    </button>
                    <span>
                      {s.phase}
                      {s.ends && ' · Ends ' + s.ends}
                    </span>
                    {s.goal && <TicketMarkdown text={s.goal} />}
                    <p>
                      {done.length} of {rows.length} done
                      {points > 0 && ' · ' + finished + ' of ' + points + ' points'}
                    </p>
                    {rows.length > 0 && (
                      <progress
                        max={rows.length}
                        value={done.length}
                        aria-label="Issues completed"
                      />
                    )}
                  </div>
                  {s.phase !== 'closed' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={'Edit ' + s.title}
                      onClick={() => {
                        write(s.goal)
                        change({ mode: 'sprint', original: s })
                      }}
                    >
                      <Pencil />
                    </Button>
                  )}
                  {s.phase === 'planned' && (
                    <Button
                      disabled={busy || !!active}
                      size="sm"
                      variant="outline"
                      onClick={() => submit({ type: 'startSprint', id: s.id })}
                    >
                      Start sprint
                    </Button>
                  )}
                  {s.phase === 'active' &&
                    (state.mode === 'finish' && state.id === s.id ? (
                      <div className="kb-finish">
                        <p>
                          Finish this sprint? {rows.length - done.length} unfinished issues will
                          leave it. Manual work returns to Backlog. Linked goals keep their status.
                        </p>
                        <div className="kb-buttons">
                          <Button variant="ghost" size="sm" disabled={busy} onClick={back}>
                            Cancel
                          </Button>
                          <Button
                            disabled={busy}
                            size="sm"
                            onClick={async () => {
                              if (await submit({ type: 'closeSprint', id: s.id })) back()
                            }}
                          >
                            Confirm finish
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        disabled={busy}
                        variant="outline"
                        onClick={() => change({ mode: 'finish', id: s.id })}
                      >
                        Finish sprint
                      </Button>
                    ))}
                </div>
              )
            })}
            <div className="kb-plan-head">
              <Layers size={16} />
              <h3>Epics</h3>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => change({ mode: 'epic' })}
              >
                <Plus />
                New epic
              </Button>
            </div>
            {!board.epics.length && <p>Group related issues across sprints.</p>}
            {board.epics.map((e) => {
              const issues = board.issues.filter((i) => i.epic === e.id)
              return (
                <div className="kb-plan-item" key={e.id}>
                  <div>
                    <button onClick={() => show({ epic: e.id })} title="Filter board by epic">
                      {e.title}
                    </button>
                    <span>
                      {issues.filter((i) => i.column === 'done').length} of {issues.length} done
                    </span>
                    {e.description && <TicketMarkdown text={e.description} />}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={'Edit ' + e.title}
                    onClick={() => {
                      write(e.description)
                      change({ mode: 'epic', original: e })
                    }}
                  >
                    <Pencil />
                  </Button>
                </div>
              )
            })}
          </>
        )}
      </div>
    </Dialog>
  )
}
