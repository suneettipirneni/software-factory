import { useEffect, useRef, useState } from 'react'
import { FilePenLine, FolderOpen, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'
import { Dialog } from '../ui'
import type { GoalDraft } from '../../shared/goalDrafts'
import { goalDrafts, watchDrafts } from './draftStore'

type ListState =
  | { phase: 'loading' }
  | { phase: 'failed'; message: string }
  | { phase: 'ready'; rows: GoalDraft[] }
  | { phase: 'confirming' | 'discarding'; draft: GoalDraft; rows: GoalDraft[] }

export function GoalDrafts({
  project,
  edit,
  view,
  savedDraftId,
  onOpenChange,
}: {
  project: string
  edit?: (draft: GoalDraft) => void
  view?: 'editing' | 'idle' | 'browsing'
  savedDraftId?: string
  onOpenChange?: (open: boolean) => void
}) {
  const [state, set] = useState<ListState>({ phase: 'loading' })
  const [managing, manage] = useState(false)
  const visible = view ? view === 'browsing' : managing
  const show = onOpenChange ?? manage
  const generation = useRef(0)
  const pending = useRef<'idle' | 'discarding' | 'refresh-needed'>('idle')
  const lastAction = useRef<string>('')
  const list = useRef<HTMLDivElement>(null)
  const launcher = useRef<HTMLButtonElement>(null)
  const returning = useRef(false)
  const opening = useRef(false)
  useEffect(() => {
    // Saving skips the list, so the editor's original row is no longer mounted.
    const savedFromList = savedDraftId && lastAction.current === 'edit-' + savedDraftId
    if (visible || (!returning.current && !savedFromList)) return
    returning.current = false
    lastAction.current = ''
    if (document.activeElement === document.body) launcher.current?.focus()
  }, [visible, savedDraftId])
  useEffect(() => {
    if (!visible || state.phase !== 'ready') return
    if (!lastAction.current && opening.current) {
      const dialog = list.current?.closest('[role="dialog"]')
      if (
        dialog &&
        document.activeElement === dialog.querySelector('[aria-label="Expand dialog"]')
      ) {
        list.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus()
      }
    } else if (lastAction.current) {
      const target = document.getElementById(lastAction.current)
      if (target && list.current?.contains(target)) target.focus()
      else if (!list.current?.closest('[role="dialog"]')?.contains(document.activeElement))
        list.current?.focus()
      lastAction.current = ''
    }
    opening.current = false
  }, [state, visible])
  async function read(discard?: GoalDraft, refresh = false) {
    if (refresh && pending.current !== 'idle') {
      pending.current = 'refresh-needed'
      return
    }
    if (discard) pending.current = 'discarding'
    const n = ++generation.current
    if (!discard && !refresh) set({ phase: 'loading' })
    try {
      const rows = await goalDrafts(
        discard
          ? { action: 'discard', id: discard.id, revision: discard.revision }
          : { action: 'list' },
      )
      if (n !== generation.current) return
      const visibleRows = rows.filter((d) => d.input.repo === project)
      set((current) => {
        if (
          refresh &&
          'draft' in current &&
          visibleRows.some(
            (d) => d.id === current.draft.id && d.revision === current.draft.revision,
          )
        )
          return { ...current, rows: visibleRows }
        return { phase: 'ready', rows: visibleRows }
      })
    } catch (e) {
      if (n === generation.current)
        set({ phase: 'failed', message: e instanceof Error ? e.message : 'Could not load drafts.' })
    } finally {
      if (discard && n === generation.current) {
        const queued = pending.current === 'refresh-needed'
        pending.current = 'idle'
        if (queued) void read(undefined, true)
      }
    }
  }
  useEffect(() => {
    if (view === 'editing') set({ phase: 'loading' })
    else void read()
    return () => {
      generation.current++
      pending.current = 'idle'
    }
  }, [project, view])
  const busy = state.phase === 'discarding'
  useEffect(() => {
    if (view === 'editing') return
    const refresh = () => void read(undefined, true)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    const stop = watchDrafts(() => {
      // The client reconciles broadcasts inside the discard transaction.
      // Focus and reconnect events instead queue a read after it settles.
      if (pending.current === 'idle') refresh()
    })
    return () => {
      stop()
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [project, view])
  const close = () => {
    if (busy) return
    if (state.phase === 'confirming') set({ phase: 'ready', rows: state.rows })
    else {
      returning.current = true
      show(false)
    }
  }
  return (
    <>
      <Button
        ref={launcher}
        type="button"
        variant="outline"
        aria-label={edit ? 'Goal drafts' : 'Manage drafts'}
        onClick={() => {
          set({ phase: 'loading' })
          opening.current = true
          show(true)
          if (!view) void read()
        }}
      >
        <FolderOpen data-icon="inline-start" />
        {edit ? 'Drafts' : 'Manage drafts'}
        {!busy && 'rows' in state && !!state.rows.length && (
          <Badge variant="secondary">{state.rows.length}</Badge>
        )}
      </Button>
      {visible && (
        <Dialog
          decision={'draft' in state}
          title={'draft' in state ? 'Discard goal draft?' : 'Goal drafts'}
          close={close}
        >
          {state.phase === 'loading' ? (
            <div role="status" className="flex items-center gap-2">
              <Spinner />
              Loading drafts…
            </div>
          ) : state.phase === 'failed' ? (
            <Alert variant="destructive">
              <AlertDescription>
                {state.message}
                <Button autoFocus variant="outline" onClick={() => void read()}>
                  Refresh drafts
                </Button>
              </AlertDescription>
            </Alert>
          ) : 'draft' in state ? (
            <div className="grid min-w-0 gap-4">
              <div className="grid min-w-0 gap-1 wrap-anywhere">
                <strong className="font-semibold">
                  {state.draft.input.title || 'Untitled goal'}
                </strong>
                <p className="text-muted-foreground">
                  Remove this draft from {project}?
                  {state.draft.input.source && ' Original Team messages will stay in place.'}
                </p>
              </div>
              <div className="grid min-w-0 gap-1 text-sm text-muted-foreground">
                <span className="line-clamp-3 wrap-anywhere">{state.draft.input.instructions}</span>
                <span className="text-xs">
                  Saved {new Date(state.draft.updated).toLocaleString()} ·{' '}
                  {state.draft.id.slice(0, 6)}
                </span>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" disabled={busy} autoFocus onClick={close}>
                  Keep draft
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => {
                    if (pending.current !== 'idle') return
                    set({ ...state, phase: 'discarding' })
                    void read(state.draft)
                  }}
                >
                  {busy ? 'Discarding…' : 'Discard draft'}
                </Button>
              </div>
            </div>
          ) : (
            <div ref={list} tabIndex={-1} className="grid min-w-0 gap-2">
              <p role="status" className="text-xs text-muted-foreground wrap-anywhere">
                {project} · {state.rows.length} of 30 saved
              </p>
              {!state.rows.length ? (
                <p className="text-sm">Save a goal before starting it to continue here later.</p>
              ) : (
                <div className="max-h-[60dvh] min-w-0 divide-y overflow-y-auto">
                  {state.rows.map((d) => {
                    const { title, instructions, source, pipeline, write, reviewBuilders } = d.input
                    const name = title || 'Untitled goal'
                    const duplicate = state.rows.some(
                      (other) =>
                        other.id !== d.id && (other.input.title || 'Untitled goal') === name,
                    )
                    const label = duplicate ? name + ' · ' + d.id.slice(0, 6) : name
                    return (
                      <div className="flex min-w-0 items-center gap-1 py-2" key={d.id}>
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-auto min-w-0 flex-1 justify-start py-2"
                          id={'edit-' + d.id}
                          aria-label={'Edit ' + label}
                          disabled={!edit}
                          onClick={() => {
                            lastAction.current = 'edit-' + d.id
                            edit?.(d)
                          }}
                        >
                          <FilePenLine data-icon="inline-start" />
                          <span className="grid min-w-0 gap-1 text-left">
                            <span className="truncate">{label}</span>
                            {instructions && (
                              <span className="truncate text-xs text-muted-foreground">
                                {instructions}
                              </span>
                            )}
                            <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                              <span className="truncate">{pipeline?.name ?? 'Select team'}</span>
                              {source && <span className="truncate">· #{source.channel}</span>}
                              <time title={new Date(d.updated).toLocaleString()}>
                                · {new Date(d.updated).toLocaleDateString()}
                              </time>
                            </span>
                            {write && (
                              <Badge variant="outline">
                                {reviewBuilders ? 'Review before edits' : 'Automatic edits'}
                              </Badge>
                            )}
                          </span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="size-9"
                          id={'discard-' + d.id}
                          aria-label={'Discard ' + label}
                          onClick={() => {
                            lastAction.current = 'discard-' + d.id
                            set({ phase: 'confirming', draft: d, rows: state.rows })
                          }}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </Dialog>
      )}
    </>
  )
}
