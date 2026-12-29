import { useEffect, useRef, useState } from 'react'
import { FilePenLine, FolderOpen, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'
import { Dialog } from '../ui'
import type { GoalDraft } from '../../shared/goalDrafts'
import { goalDrafts } from './draftStore'

type ListState =
  | { phase: 'loading' }
  | { phase: 'failed'; message: string }
  | { phase: 'ready'; rows: GoalDraft[] }
  | { phase: 'confirming' | 'discarding'; draft: GoalDraft; rows: GoalDraft[] }

export function GoalDrafts({
  project,
  edit,
  view,
  onOpenChange,
}: {
  project: string
  edit?: (draft: GoalDraft) => void
  view?: 'editing' | 'idle' | 'browsing'
  onOpenChange?: (open: boolean) => void
}) {
  const [state, set] = useState<ListState>({ phase: 'loading' })
  const [managing, manage] = useState(false)
  const visible = view ? view === 'browsing' : managing
  const show = onOpenChange ?? manage
  const generation = useRef(0)
  const lastAction = useRef<string>('')
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (visible && state.phase === 'ready' && lastAction.current) {
      list.current?.querySelector<HTMLButtonElement>('[id="' + lastAction.current + '"]')?.focus()
    }
  }, [state, visible])
  async function read(discard?: GoalDraft) {
    const n = ++generation.current
    if (!discard) set({ phase: 'loading' })
    try {
      const rows = await goalDrafts(
        discard
          ? { action: 'discard', id: discard.id, revision: discard.revision }
          : { action: 'list' },
      )
      if (n !== generation.current) return
      set({ phase: 'ready', rows: rows.filter((d) => d.input.repo === project) })
    } catch (e) {
      if (n === generation.current)
        set({ phase: 'failed', message: e instanceof Error ? e.message : 'Could not load drafts.' })
    }
  }
  useEffect(() => {
    if (view !== 'editing') void read()
    return () => {
      generation.current++
    }
  }, [project, view])
  const busy = state.phase === 'discarding'
  const close = () => {
    if (!busy) show(false)
  }
  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-label={edit ? 'Goal drafts' : 'Manage drafts'}
        onClick={() => {
          show(true)
          if (!view) void read()
        }}
      >
        <FolderOpen data-icon="inline-start" />
        {edit ? 'Drafts' : 'Manage drafts'}
        {'rows' in state && !!state.rows.length && (
          <Badge variant="secondary">{state.rows.length}</Badge>
        )}
      </Button>
      {visible && (
        <Dialog title={'draft' in state ? 'Discard goal draft?' : 'Goal drafts'} close={close}>
          {state.phase === 'loading' ? (
            <div role="status" className="flex items-center gap-2">
              <Spinner />
              Loading drafts…
            </div>
          ) : state.phase === 'failed' ? (
            <Alert variant="destructive">
              <AlertDescription>
                {state.message}
                <Button variant="outline" onClick={() => void read()}>
                  Refresh drafts
                </Button>
              </AlertDescription>
            </Alert>
          ) : 'draft' in state ? (
            <div className="grid gap-4">
              <p className="wrap-anywhere">
                Remove “{state.draft.input.title || 'Untitled goal'}” from {project}? Original Team
                messages will stay in place.
              </p>
              <div className="grid min-w-0 gap-1 text-sm text-muted-foreground">
                <span className="line-clamp-3 wrap-anywhere">{state.draft.input.instructions}</span>
                <span className="text-xs">
                  Saved {new Date(state.draft.updated).toLocaleString()} ·{' '}
                  {state.draft.id.slice(0, 6)}
                </span>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => set({ phase: 'ready', rows: state.rows })}
                >
                  Keep draft
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => {
                    set({ ...state, phase: 'discarding' })
                    void read(state.draft)
                  }}
                >
                  Discard draft
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid min-w-0 gap-2">
              <p className="text-xs text-muted-foreground wrap-anywhere">
                {project} · {state.rows.length} of 30 saved
              </p>
              {!state.rows.length ? (
                <p className="text-sm">Save a goal before starting it to continue here later.</p>
              ) : (
                <div ref={list} className="max-h-[60dvh] min-w-0 divide-y overflow-y-auto">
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
