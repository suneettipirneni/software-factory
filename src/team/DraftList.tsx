import { sessionCode } from '../../shared/sessionCode'
import { useReducer } from 'react'
import { Copy, FilePenLine, Trash2, CornerDownRight } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { TeamDraft, TeamPost } from '../../shared/contracts'
import { Dialog } from '../ui'
import type { TeamState } from './useTeam'
import { draftParent } from './drafts'
import { draftDialog } from './draftDialog'

type Props = {
  team: TeamState
  repo: string
  posts: TeamPost[]
  jump: (channel: string, parent?: string) => void
}
export function Drafts({ team, repo, posts, jump }: Props) {
  const [view, send] = useReducer(draftDialog, { phase: 'closed' })
  const drafts = team.drafts.filter((d) => d.repo === repo).sort((a, b) => b.updated - a.updated)
  function close() {
    send({ type: 'close' })
  }
  function open(d: TeamDraft) {
    close()
    jump(d.channel, d.parent)
  }
  return (
    <>
      <Button
        variant="ghost"
        aria-label={'Drafts ' + drafts.length}
        onClick={() => send({ type: 'show' })}
      >
        <FilePenLine /> Drafts <small>{drafts.length}</small>
      </Button>
      {view.phase !== 'closed' && (
        <Dialog
          decision={view.phase === 'discard'}
          title={view.phase === 'discard' ? 'Discard draft?' : 'Drafts'}
          close={view.phase === 'discard' ? () => send({ type: 'keep' }) : close}
        >
          {view.phase === 'discard' ? (
            <>
              <p className="text-sm break-words">
                Discard this unsent message in #{view.draft.channel}?
              </p>
              <p className="line-clamp-4 break-words text-sm text-muted-foreground">
                {view.draft.body}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button autoFocus variant="outline" onClick={() => send({ type: 'keep' })}>
                  Keep editing
                </Button>
                <Button
                  variant="destructive"
                  className="text-red-300"
                  disabled={team.pending.has(view.draft.id)}
                  onClick={() => {
                    if (team.discardDraft(view.draft))
                      send({ type: 'discarded', draft: view.draft })
                    else send({ type: 'keep' })
                  }}
                >
                  Discard draft
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground break-words">
                {drafts.length ? 'Unsent messages in ' : 'No drafts in '}
                {repo}
              </p>
              <div className="max-h-[60dvh] divide-y overflow-y-auto">
                {drafts.map((d) => {
                  const root = draftParent(d, posts)
                  const orphan = !!d.parent && !root
                  const pending = team.pending.get(d.id)
                  return (
                    <article key={d.id} className="grid min-w-0 gap-1.5 py-3">
                      <header className="flex items-baseline gap-2 text-xs">
                        <strong className="min-w-0 break-all font-medium">#{d.channel}</strong>
                        <time
                          className="ml-auto shrink-0 text-muted-foreground"
                          title={new Date(d.updated).toLocaleString()}
                        >
                          {new Date(d.updated).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </time>
                      </header>
                      {d.answerTo ? (
                        <div className="min-w-0 border-l-2 border-amber-400/60 pl-2 text-xs">
                          <strong className="block truncate">
                            Answer to {d.answerTo.author} · {sessionCode(d.answerTo.source)}
                          </strong>
                          <p className="line-clamp-2 wrap-anywhere text-muted-foreground">
                            {d.answerTo.body}
                          </p>
                          {orphan && <span className="text-amber-300">Thread unavailable</span>}
                        </div>
                      ) : (
                        d.parent && (
                          <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                            <CornerDownRight className="size-3 shrink-0" />
                            {root ? (
                              <span className="truncate" title={root.body}>
                                {root.author} · {root.body}
                              </span>
                            ) : (
                              <span className="text-amber-300">Thread unavailable</span>
                            )}
                          </div>
                        )
                      )}
                      <p className="line-clamp-2 min-w-0 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {d.body}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!orphan ? (
                          <Button size="xs" variant="outline" onClick={() => open(d)}>
                            Open draft
                          </Button>
                        ) : (
                          <>
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={!!pending}
                              onClick={() => {
                                if (team.moveDraft(d)) open({ ...d, parent: undefined })
                              }}
                            >
                              Move to channel
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                void navigator.clipboard.writeText(d.body).then(
                                  () => toast.success('Draft copied'),
                                  () => toast.error('Could not copy draft'),
                                )
                              }
                            >
                              <Copy />
                              Copy
                            </Button>
                          </>
                        )}
                        {pending?.phase === 'retry' && (
                          <Button size="xs" variant="secondary" onClick={() => team.retryDraft(d)}>
                            Retry save
                          </Button>
                        )}
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          className="ml-auto text-muted-foreground"
                          title="Discard draft"
                          aria-label={'Discard draft in #' + d.channel}
                          autoFocus={view.restore === d.id}
                          disabled={!!pending}
                          onClick={() => send({ type: 'review', draft: d })}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </article>
                  )
                })}
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
