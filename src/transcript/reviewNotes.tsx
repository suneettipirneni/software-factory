import { changeThread, threadState, replyLimit, type ThreadAction } from './replyDraft'
import './replyDraft.css'
import { reviewPath } from './delivery'
import { useId, useState } from 'react'
import {
  Check,
  Undo2,
  FileDiff,
  MessageCircle,
  ChevronDown,
  Send,
  CornerDownRight,
} from 'lucide-react'
import type { Task, PatchNote } from '../tasks/types'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { location, outdated } from './threads'
export { location, reviewDraft } from './threads'

export type Context = {
  onLocate?: (note: PatchNote) => void
  task: Task
  change: (patch: Partial<Task>) => void
}
function timestamp(at?: number) {
  return at
    ? new Date(at).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''
}
function Thread({ task, change, note, onLocate }: { note: PatchNote } & Context) {
  const draft = note.replyDraft ?? ''
  const hintId = useId()
  const [replying, reply] = useState(false)
  const [expanded, toggle] = useState(!note.resolved || !!draft)
  const replies = note.replies || []
  const stale = outdated(task.entries, note)
  const state = threadState(task, note)
  const editable = state !== 'locked'
  const canReply = editable && !note.resolved
  function apply(event: ThreadAction) {
    const patch = changeThread(task, note, event)
    if (!patch) return
    change(patch)
    reply(event.type === 'edit')
    if (event.type === 'resolve' || event.type === 'reopen') toggle(event.type === 'reopen')
  }
  return (
    <Collapsible
      open={expanded}
      onOpenChange={toggle}
      className="patch-note"
      data-resolved={note.resolved}
      data-thread-id={note.id}
    >
      <div className="thread-heading">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" title={note.path}>
            <ChevronDown />
            <strong className="truncate">
              <span aria-hidden="true">{reviewPath(note.path)}</span>
              <span className="sr-only">{note.path}</span>
            </strong>
            <span className="thread-location truncate" title={location(note.line)}>
              {location(note.line)}
            </span>
            {!!replies.length && (
              <span className="thread-count">
                {replies.length} <span>{replies.length === 1 ? 'reply' : 'replies'}</span>
              </span>
            )}
          </Button>
        </CollapsibleTrigger>
        {draft.trim() && (
          <Badge variant="outline" className="thread-draft" title="Unsent reply">
            Draft
          </Badge>
        )}
        {stale && <Badge variant="outline">Outdated</Badge>}
        {editable && (
          <Button
            size="xs"
            variant="ghost"
            disabled={state === 'draft'}
            title={state === 'draft' ? 'Post or discard the reply before resolving' : undefined}
            onClick={() => apply({ type: note.resolved ? 'reopen' : 'resolve' })}
          >
            {note.resolved ? (
              <>
                <Undo2 />
                Reopen
              </>
            ) : (
              <>
                <Check />
                Resolve
              </>
            )}
          </Button>
        )}
      </div>
      <CollapsibleContent>
        <div className="thread-body">
          <div className="thread-author">
            You <time>{timestamp(note.created)}</time>
            {onLocate && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="ml-auto"
                onClick={() => onLocate(note)}
              >
                <FileDiff />
                View patch
              </Button>
            )}
          </div>
          <p>{note.body}</p>
          {replies.map((r) => (
            <div className="thread-reply" key={r.id}>
              <div className="thread-author">
                <CornerDownRight /> You <time>{timestamp(r.created)}</time>
              </div>
              <p>{r.body}</p>
            </div>
          ))}
          {draft || (replying && canReply) ? (
            <form
              className="thread-form"
              onSubmit={(e) => {
                e.preventDefault()
                if (state === 'draft')
                  apply({ type: 'post', id: crypto.randomUUID(), created: Date.now() })
              }}
            >
              <Textarea
                aria-label="Thread reply"
                aria-describedby={hintId}
                autoFocus={replying}
                readOnly={!canReply}
                maxLength={replyLimit}
                placeholder="Reply to this thread…"
                value={draft}
                onChange={(e) => apply({ type: 'edit', body: e.target.value })}
              />
              <div>
                <small id={hintId}>
                  {note.resolved && editable
                    ? 'Reopen to reply'
                    : 'Local draft · Not sent to Codex'}
                </small>
                {editable &&
                  (draft ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => apply({ type: 'discard' })}
                    >
                      Discard draft
                    </Button>
                  ) : (
                    <Button type="button" size="xs" variant="ghost" onClick={() => reply(false)}>
                      Cancel
                    </Button>
                  ))}
                {canReply && (
                  <Button
                    type="submit"
                    size="xs"
                    disabled={state !== 'draft' || draft.length > replyLimit}
                  >
                    <Send />
                    Post reply
                  </Button>
                )}
              </div>
            </form>
          ) : (
            canReply && (
              <Button size="xs" variant="ghost" onClick={() => reply(true)}>
                <MessageCircle />
                Reply
              </Button>
            )
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
export function Notes({ task, change, items, onLocate }: Context & { items: PatchNote[] }) {
  return items.map((note) => (
    <Thread
      key={JSON.stringify([task.repo, task.id, note.id])}
      onLocate={onLocate}
      note={note}
      task={task}
      change={change}
    />
  ))
}
