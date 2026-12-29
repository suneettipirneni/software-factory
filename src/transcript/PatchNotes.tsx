import { reviewPath } from './delivery'
import { Notes, location, type Context } from './reviewNotes'
import { useState, useCallback, useLayoutEffect, useRef, useMemo } from 'react'
import type { SelectedLineRange } from '@pierre/diffs'
import type { PatchNote } from '../tasks/types'
import { belongsTo, type Patch } from './patchIndex'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog } from '../ui'
import { MessageSquarePlus, Copy, CheckCheck } from 'lucide-react'
import { copy } from './copy'
import CodeDiff from './CodeDiff'

export function PatchReview({
  task,
  change,
  patch,
  focused,
  focusNote,
  reviewed,
  mark,
  raw,
  split,
  wrap,
}: Partial<Context> & {
  patch: Patch
  focused?: boolean
  focusNote?: PatchNote
  reviewed?: boolean
  mark?: () => void
  raw: boolean
  split: boolean
  wrap: boolean
}) {
  const { entry, index, id } = patch
  const section = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!focused) return
    section.current?.focus({ preventScroll: true })
    section.current?.scrollIntoView({ block: 'start' })
  }, [focused, id])
  const [draft, edit] = useState<{ line?: SelectedLineRange }>()
  const selectLine = useCallback((line: SelectedLineRange) => edit({ line }), [])
  const canComment =
    id && task && change && task.stage !== 'Done' && task.source !== 'Transcript' && !task.following
  const items = useMemo(
    () => task?.comments?.filter((note) => belongsTo(note, patch)) ?? [],
    [task?.comments, patch],
  )
  return (
    <section
      ref={section}
      data-patch-id={id}
      data-target={focused}
      tabIndex={-1}
      aria-label={entry.text + ' · Revision ' + (index + 1)}
    >
      <header>
        <span className="flex-1 truncate" title={entry.text}>
          <span aria-hidden="true">{reviewPath(entry.text)}</span>
          <span className="sr-only">{entry.text}</span>
        </span>
        {patch.total > 1 && (
          <span className="patch-number" title="Revision">
            {index + 1}/{patch.total}
          </span>
        )}
        {id && task && change && mark && (
          <Button
            variant="ghost"
            size="xs"
            title={reviewed ? 'Mark unreviewed' : 'Mark reviewed'}
            aria-label={reviewed ? 'Mark unreviewed' : 'Mark reviewed'}
            aria-pressed={reviewed}
            onClick={mark}
          >
            <CheckCheck data-icon="inline-start" />
            <span className="review-caption">{reviewed ? 'Reviewed' : 'Review'}</span>
          </Button>
        )}
        {canComment && (
          <Button size="sm" variant="ghost" onClick={() => edit({})}>
            <MessageSquarePlus />
            Comment
          </Button>
        )}
        <Button
          title="Copy patch"
          variant="ghost"
          size="icon-sm"
          onClick={() => copy(entry.detail || entry.text)}
        >
          <Copy />
        </Button>
      </header>
      {entry.origin && <p className="px-3 py-1 text-xs text-muted-foreground">{entry.origin}</p>}
      {raw ? (
        <pre style={{ whiteSpace: wrap ? 'pre-wrap' : 'pre' }}>
          {entry.detail || 'No patch supplied'}
        </pre>
      ) : (
        <CodeDiff
          entry={entry}
          notes={items}
          focusNote={focusNote}
          split={split}
          wrap={wrap}
          onComment={canComment ? selectLine : undefined}
        />
      )}
      {task && change && <Notes task={task} change={change} items={items} />}
      {draft && task && change && (
        <Dialog
          title="Add review comment"
          description={reviewPath(entry.text) + ' · ' + location(draft.line)}
          close={() => edit(undefined)}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const body = String(new FormData(e.currentTarget).get('comment')).trim()
              if (!body) return
              change({
                comments: [
                  ...(task?.comments || []),
                  {
                    id: crypto.randomUUID(),
                    created: Date.now(),
                    path: entry.text,
                    index,
                    patchId: id,
                    body,
                    line: draft.line,
                    resolved: false,
                  },
                ],
              })
              edit(undefined)
            }}
          >
            {reviewPath(entry.text) !== entry.text && (
              <p className="break-all font-mono text-xs text-muted-foreground">{entry.text}</p>
            )}
            <Textarea
              name="comment"
              autoFocus
              aria-label="Review comment"
              placeholder="What needs attention here?"
              required
              maxLength={2000}
            />
            <Button>Save comment</Button>
          </form>
        </Dialog>
      )}
    </section>
  )
}
