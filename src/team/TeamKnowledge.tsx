import { useEffect, useReducer, useRef, useState } from 'react'
import { BookPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog } from '../ui'
import type { Library, RecordItem } from '../workspace/library'
import { connected, flushWrites, persist, stored } from '../workspace/storage'
import type { Update } from './feed'
import {
  containsReference,
  excerptLimit,
  prepareReference,
  selectionLimit,
  submission,
  type ReferenceDraft,
} from './knowledgeDraft'

type Props = { initial: ReferenceDraft; library: Library; visible: Update[]; close: () => void }
export function TeamKnowledge({ initial, library, visible, close }: Props) {
  const [draft, set] = useState(initial)
  const [status, send] = useReducer(submission, { phase: 'editing' })
  const submitted = useRef(false)
  const editing = status.phase === 'editing'
  const count = draft.sources.filter((s) => s.selected).length
  const ready = prepareReference(draft, library.repo, visible, library.data)
  function update(next: ReferenceDraft) {
    if (!editing) return
    send({ type: 'edit' })
    set(next)
  }
  function save() {
    if (submitted.current || !editing || ready.phase !== 'ready') return
    submitted.current = true
    if (!library.save(ready.entry)) {
      submitted.current = false
      send({ type: 'rejected' })
      return
    }
    send({ type: 'save', entry: ready.entry })
  }

  // useLibrary enqueues its write in a parent effect. Start the flush after
  // that commit's effects, and retry only the queue on a lost acknowledgement.
  useEffect(() => {
    if (status.phase !== 'saving') return
    let active = true
    const attempt = status
    queueMicrotask(async () => {
      if (!active) return
      try {
        await flushWrites()
        if (active)
          send({
            type: containsReference(stored<RecordItem[]>('library', []), attempt.entry)
              ? 'confirmed'
              : 'failed',
            attempt,
          })
      } catch {
        if (active) send({ type: 'failed', attempt })
      }
    })
    return () => {
      active = false
    }
  }, [status])
  useEffect(() => {
    if (status.phase !== 'saved' || status.entry.repo !== library.repo) return
    toast.success('Saved to Knowledge · ' + status.entry.name, { id: status.entry.id })
    close()
  }, [status, library.repo, close])

  const message =
    status.phase === 'editing'
      ? (status.message ?? (ready.phase === 'blocked' ? ready.message : undefined))
      : status.phase === 'unconfirmed'
        ? status.message
        : undefined
  return (
    <Dialog title="Save to Knowledge" description={'Project only · ' + draft.repo} close={close}>
      <form
        className="grid min-w-0 gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <label className="grid gap-1 text-sm">
          Reference title
          <Input
            value={draft.name}
            maxLength={62}
            readOnly={!editing}
            onChange={(e) => update({ ...draft, name: e.target.value })}
          />
        </label>
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Visible thread messages</span>
          <span>
            {count} of {selectionLimit} selected
          </span>
        </div>
        <div className="max-h-[44dvh] min-w-0 overflow-y-auto rounded-md border divide-y">
          {draft.sources.map((source) => {
            function patch(change: { selected?: boolean; body?: string }) {
              update({
                ...draft,
                sources: draft.sources.map((s) => (s === source ? { ...s, ...change } : s)),
              })
            }
            return (
              <div key={source.id} className="grid min-w-0 gap-1.5 p-2.5">
                <label className="flex items-start gap-2 text-xs">
                  <Checkbox
                    checked={source.selected}
                    aria-label={'Include ' + source.byline}
                    disabled={!editing || (!source.selected && count >= selectionLimit)}
                    onCheckedChange={(value) => patch({ selected: value === true })}
                  />
                  <span className="min-w-0 break-words">{source.byline}</span>
                </label>
                {source.selected ? (
                  <>
                    <Textarea
                      aria-label={'Reference text from ' + source.byline}
                      className="min-h-20 max-h-48 text-sm"
                      readOnly={!editing}
                      value={source.body}
                      maxLength={excerptLimit}
                      onChange={(e) => patch({ body: e.target.value })}
                    />
                    {source.clipped && (
                      <small className="text-muted-foreground">
                        Excerpt shortened to {excerptLimit} characters
                      </small>
                    )}
                  </>
                ) : (
                  <p className="line-clamp-2 pl-6 text-xs wrap-anywhere text-muted-foreground">
                    {source.text}
                  </p>
                )}
              </div>
            )
          })}
        </div>
        {message && (
          <p role="alert" className="text-xs text-amber-300">
            {message}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            {editing ? 'Cancel' : 'Close'}
          </Button>
          {status.phase === 'unconfirmed' ? (
            <Button
              type="button"
              size="sm"
              disabled={draft.repo !== library.repo}
              onClick={() => {
                // Standalone mode has no database retry queue.
                if (!connected && containsReference(library.data, status.entry))
                  persist('library', library.data)
                send({ type: 'retry' })
              }}
            >
              Retry save
            </Button>
          ) : (
            <Button type="submit" size="sm" disabled={!editing || ready.phase !== 'ready'}>
              <BookPlus />
              {editing ? 'Save reference' : 'Saving…'}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  )
}
