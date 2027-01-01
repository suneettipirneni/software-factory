import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { lessonDraft, type Lesson } from '../../shared/production/lessons'
import { useProjectWork } from './ProjectWork'

export function ReviewLessons({ lessons, active }: { lessons: Lesson[]; active: boolean }) {
  // Keep only in-progress editors when hidden. A removed lesson cannot
  // be saved again, but the person editing can still copy their draft.
  const [editing, remember] = useState<Lesson[]>([])
  const missing = editing.filter((item) => !lessons.some((l) => l.id === item.id))
  const rows = active ? [...lessons, ...missing] : editing
  if (!rows.length) return null
  return (
    <section
      id={active ? 'lessons' : undefined}
      tabIndex={-1}
      aria-label="Lessons from independent review"
      className="grid gap-2"
    >
      <h3>
        Lessons from independent review <span>({lessons.length})</span>
      </h3>
      <p className="text-muted-foreground">
        Teammates suggest checks for related work. Your feedback takes priority.
      </p>
      {rows.map((l) => (
        <ReviewLesson
          key={l.id}
          lesson={l}
          active={active}
          missing={missing.includes(l)}
          onEdit={(editing) =>
            remember((items) =>
              editing ? [...items, l] : items.filter((item) => item.id !== l.id),
            )
          }
        />
      ))}
    </section>
  )
}

type Editor = {
  phase: 'editing' | 'saving' | 'failed'
  revision: number
  previous: string
  check: string
}
function sentence(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1) + '.'
}

// Strip sentence punctuation only. Never turn paths, domains, or arbitrary
// symbols into acceptable technical words. Validate the exact saved form.
function correction(lesson: Lesson, draft: Editor) {
  if (lesson.revision !== draft.revision || lesson.check !== draft.previous)
    return { error: 'This lesson changed. Copy your edit before reopening the current check.' }
  if (draft.check.length > 500) return { error: 'Use 3 to 15 words, up to 110 characters.' }
  const check = draft.check
    .trim()
    .replace(/[.!?]$/, '')
    .replace(/[,;:](?=\s)/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
  if (check === lesson.check) return { error: '' }
  if (!/^[a-z ]+$/.test(check))
    return { error: 'Use a short sentence without links, paths, numbers or code.' }
  const length = check.split(' ').length
  if (length < 3 || length > 15 || check.length > 110)
    return { error: 'Use 3 to 15 words, up to 110 characters.' }
  const { trigger, failure, scope } = lesson
  if (lessonDraft({ trigger, failure, scope, check })) return { check }
  if (
    lessonDraft({ trigger, failure, scope, check: 'verify ' + check.split(' ').slice(1).join(' ') })
  )
    return { error: 'Start with a test action like “Verify”, “Compare” or “Check”.' }
  return {
    error:
      scope === 'global'
        ? 'Use general terms without names or private details. Try “Verify repeated clicks after reload.”'
        : 'Describe a technical check without private details or commands.',
  }
}
function ReviewLesson({
  lesson,
  active,
  missing,
  onEdit,
}: {
  lesson: Lesson
  active: boolean
  missing: boolean
  onEdit: (editing: boolean) => void
}) {
  const { desk, run } = useProjectWork()
  const [draft, set] = useState<Editor>()
  const row = useRef<HTMLElement>(null)
  const help = useId()
  const { trigger, failure, check, id, scope, sessions, landings } = lesson
  const selected = active && !missing && desk.memoryId === id
  useEffect(() => {
    if (selected) row.current?.focus()
  }, [selected])
  const result =
    draft &&
    (missing
      ? { error: 'This lesson was removed. Copy your draft before closing.' }
      : correction(lesson, draft))
  const saving = draft?.phase === 'saving'
  const busy = saving || desk.phase === 'writing'
  return (
    <article
      ref={row}
      tabIndex={-1}
      aria-label={missing ? 'Unsaved correction' : sentence(trigger)}
      className="grid min-w-0 scroll-my-12 gap-2 border-t py-3 wrap-anywhere focus:rounded-md focus:outline-2 focus:outline-offset-4 focus:outline-primary"
    >
      {!missing && (
        <>
          <p className="text-xs text-muted-foreground">
            {scope === 'global' ? 'Across projects' : 'This project'} ·{' '}
            {sessions > 0 && sessions + (sessions === 1 ? ' session review' : ' session reviews')}
            {landings > 0 &&
              (sessions ? ' · ' : '') + landings + (landings === 1 ? ' landing' : ' landings')}
            {lesson.corrected ? ' · Edited by you' : ''}
          </p>
          <p>
            <strong>When</strong> {trigger}
            <br />
            <strong>Risk</strong> {sentence(failure)}
          </p>
        </>
      )}
      {draft ? (
        <form
          className="grid min-w-0 gap-2"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!result?.check || busy) return
            set({ ...draft, phase: 'saving' })
            try {
              const ok = await run({
                type: 'correctLesson',
                id,
                revision: draft.revision,
                previous: draft.previous,
                check: result.check,
              })
              if (ok) onEdit(false)
              set(ok ? undefined : { ...draft, phase: 'failed' })
            } catch {
              set({ ...draft, phase: 'failed' })
            }
          }}
        >
          <label>
            Check for next time
            <Input
              autoFocus
              aria-describedby={help}
              aria-invalid={!!result?.error}
              value={draft.check}
              disabled={saving}
              onChange={(e) => set({ ...draft, check: e.target.value, phase: 'editing' })}
            />
          </label>
          <p id={help} aria-live="polite" className="text-xs text-muted-foreground">
            {result?.error ||
              (result?.check
                ? 'Will save “' + sentence(result.check) + '”'
                : 'Describe what to verify next time. Keep private details out.')}
          </p>
          {draft.phase === 'failed' && (
            <p role="alert">Correction not saved. Your draft is still here.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!result?.check || busy}>
              {saving ? 'Saving…' : 'Save check'}
            </Button>
            <Button
              type="button"
              disabled={saving}
              size="sm"
              variant="ghost"
              onClick={() => {
                onEdit(false)
                set(undefined)
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p>
            <strong>Suggested check</strong> {sentence(check)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                onEdit(true)
                set({
                  phase: 'editing',
                  revision: lesson.revision,
                  previous: check,
                  check: sentence(check),
                })
              }}
            >
              Correct lesson
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void run({ type: 'forgetLesson', id, revision: lesson.revision })}
            >
              Forget lesson
            </Button>
          </div>
        </>
      )}
    </article>
  )
}
