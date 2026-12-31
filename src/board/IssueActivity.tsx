import { Pencil, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Issue } from '../../shared/board'
import { MarkdownEditor, TicketMarkdown } from './TicketMarkdown'
import { useBoard } from './useBoard'

export type CommentDraft =
  | { kind: 'new'; text: string }
  | { kind: 'edit'; text: string; index: number; previous: Issue['history'][number] }

export function IssueActivity({
  issue,
  draft,
  write,
}: {
  issue: Issue
  draft: CommentDraft
  write: (draft: CommentDraft) => void
}) {
  const { submit, busy } = useBoard()
  const editing = draft.kind === 'edit'
  const stale =
    editing && JSON.stringify(issue.history[draft.index]) !== JSON.stringify(draft.previous)
  const valid =
    !busy && !stale && !!draft.text.trim() && (!editing || draft.text !== draft.previous.text)
  const clear = () => write({ kind: 'new', text: '' })
  const composer = (
    <form
      className="issue-comment"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!valid) return
        const args = { id: issue.id, text: draft.text }
        const saved = await submit(
          editing
            ? { type: 'editComment', index: draft.index, ...args }
            : { type: 'comment', ...args },
        )
        if (saved) clear()
      }}
    >
      <fieldset disabled={busy}>
        <MarkdownEditor
          value={draft.text}
          change={(text) => write({ ...draft, text })}
          label={editing ? 'Edit comment text' : 'Comment'}
          compact
          limit={2000}
          placeholder="Add a comment…"
        />
        {stale && <p role="alert">This comment changed. Copy your draft before cancelling.</p>}
        <div className="flex justify-end gap-1">
          {editing && (
            <Button type="button" variant="ghost" size="xs" onClick={clear}>
              Cancel edit
            </Button>
          )}
          <Button size="xs" variant="secondary" disabled={!valid}>
            <Send />
            {editing ? 'Save comment' : 'Post comment'}
          </Button>
        </div>
      </fieldset>
    </form>
  )
  return (
    <section className="kb-activity">
      <h3>Activity</h3>
      {(!editing || stale) && composer}
      {issue.history
        .map((entry, index) => ({ entry, index }))
        .reverse()
        .map(({ entry, index }) => {
          const active = editing && !stale && draft.index === index
          return (
            <div className="issue-event" key={index} data-comment={entry.comment || undefined}>
              <div className="issue-byline">
                <strong>{entry.actor}</strong>
                {entry.role && <span>{entry.role}</span>}
                <time dateTime={new Date(entry.at).toISOString()}>
                  {new Date(entry.at).toLocaleString()}
                </time>
                {entry.comment && !entry.actorId && entry.actor === 'You' && !active && (
                  <Button
                    type="button"
                    className="ml-auto"
                    size="xs"
                    variant="ghost"
                    disabled={busy || editing || !!draft.text.trim()}
                    onClick={(e) => {
                      const row = e.currentTarget.closest('.issue-event')
                      write({ kind: 'edit', index, previous: entry, text: entry.text })
                      requestAnimationFrame(() => row?.querySelector('textarea')?.focus())
                    }}
                  >
                    <Pencil />
                    Edit comment
                  </Button>
                )}
              </div>
              {active ? (
                composer
              ) : entry.comment ? (
                <TicketMarkdown text={entry.text} />
              ) : (
                <p>{entry.text}</p>
              )}
              {!!entry.edits?.length && (
                <details>
                  <summary>
                    Edited · {entry.edits.length} previous{' '}
                    {entry.edits.length === 1 ? 'version' : 'versions'}
                  </summary>
                  {entry.edits.map((previous, i) => (
                    <div key={i}>
                      <time dateTime={new Date(previous.at).toISOString()}>
                        {new Date(previous.at).toLocaleString()}
                      </time>
                      <TicketMarkdown text={previous.text} />
                    </div>
                  ))}
                </details>
              )}
            </div>
          )
        })}
    </section>
  )
}
