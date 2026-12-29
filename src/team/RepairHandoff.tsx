import { useEffect, useState, useRef } from 'react'
import { RepairStatus } from './RepairStatus'
import { ArrowUpRight, CheckCircle2, GitBranchPlus, FolderGit2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
} from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import type { TeamPost } from '../../shared/contracts'
import type { BranchTopic } from '../../shared/branchTopic'
import { RepairBrief } from './RepairBrief'
import { useRepairHandoff } from './useRepairHandoff'
const labels = {
  creating: 'Creation unconfirmed',
  failed: 'Creation failed',
  created: 'Draft unconfirmed',
}
export function RepairHandoff({
  post,
  posts,
  topic,
  fix,
}: {
  post: TeamPost
  posts: TeamPost[]
  topic: BranchTopic
  fix?: { id: string }
}) {
  const {
    rows,
    history,
    flow,
    fields,
    replies,
    busy,
    invalid,
    tooLong,
    enabled,
    refresh,
    recover,
    save,
    open,
    edit,
    change,
    close,
  } = useRepairHandoff(post, topic, fix)
  const [expanded, expand] = useState(fix?.id)
  const destination = useRef<HTMLDivElement>(null)
  const revealed = useRef<{ id: string } | undefined>(undefined)
  useEffect(() => {
    if (fix) expand(fix.id)
  }, [fix])
  useEffect(() => {
    if (!fix || history !== 'ready' || expanded !== fix.id || revealed.current === fix) return
    const frame = requestAnimationFrame(() => {
      if (!destination.current) return
      revealed.current = fix
      destination.current.scrollIntoView({ block: 'nearest' })
      destination.current.querySelector('button')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [fix, history, expanded, rows])
  const done = 'receipt' in flow
  return (
    <div className="grid min-w-0 gap-1 border-t pt-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Button
          variant="secondary"
          size="xs"
          disabled={flow.phase === 'recovering'}
          onClick={() => edit(posts)}
        >
          <GitBranchPlus />
          Prepare isolated fix
        </Button>
        {history === 'failed' && (
          <Button variant="ghost" size="xs" onClick={refresh}>
            Retry loading fixes
          </Button>
        )}
      </div>
      {rows.length > 0 && (
        <div
          className="max-h-[min(36dvh,18rem)] overflow-y-auto"
          aria-label="Isolated fixes"
          role="region"
          tabIndex={0}
        >
          {rows.map((r) => (
            <div key={r.id} ref={r.id === fix?.id ? destination : undefined}>
              {r.phase === 'ready' ? (
                <RepairStatus
                  receipt={r}
                  open={() => open(r)}
                  expanded={expanded === r.id}
                  toggle={(value) => expand(value ? r.id : undefined)}
                />
              ) : (
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 py-1">
                  <FolderGit2 className="size-3.5" />
                  <code className="min-w-0 flex-1 truncate" title={r.title}>
                    {r.branch}
                  </code>
                  {r.phase === 'created' ? (
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={flow.phase === 'recovering'}
                      onClick={() => recover(r.id)}
                    >
                      {flow.phase === 'recovering' && flow.id === r.id && <Spinner />}Recover draft
                    </Button>
                  ) : (
                    <span>{labels[r.phase]}</span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <Dialog
        open={flow.phase !== 'idle' && flow.phase !== 'recovering'}
        onOpenChange={(visible) => {
          if (!visible) close()
        }}
      >
        <DialogContent
          showCloseButton={!busy}
          className="repair-dialog max-h-[92dvh] grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-[580px]"
        >
          <DialogHeader className="gap-1 border-b px-4 py-3 pr-10">
            <DialogTitle>{done ? 'Isolated fix' : 'Prepare isolated fix'}</DialogTitle>
            <DialogDescription>
              {done
                ? 'The worktree has its own project journal.'
                : flow.phase === 'recovered'
                  ? 'This worktree already exists. Confirm the original brief to finish saving its draft.'
                  : 'Create a local branch and save a delivery goal for review.'}
            </DialogDescription>
          </DialogHeader>
          <div className="min-w-0 overflow-y-auto px-4 py-3">
            {done ? (
              <div className="grid min-w-0 gap-2 wrap-anywhere">
                <div className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                  {flow.receipt.title}
                </div>
                <code className="text-xs">
                  {flow.receipt.branch} · {topic.head.slice(0, 10)}
                </code>
                {flow.phase === 'saved' && (
                  <p>
                    Draft saved. Choose a team and review Builder permissions in the new checkout.
                    No agents have started.
                  </p>
                )}
              </div>
            ) : (
              <RepairBrief
                topic={topic}
                replies={replies}
                value={fields}
                disabled={busy || flow.phase === 'recovered'}
                onChange={change}
              />
            )}
          </div>
          <div className="grid gap-2 border-t bg-muted/20 px-4 py-3">
            {'message' in flow ? (
              <p
                role="alert"
                className="max-h-24 overflow-y-auto text-xs wrap-anywhere text-destructive"
              >
                {flow.message}
              </p>
            ) : (
              !done &&
              (invalid === 'branch' && fields.branch.length > 0 ? (
                <p role="status" className="text-xs">
                  Use a valid Git branch name with letters, digits, dots, slashes, underscores or
                  hyphens.
                </p>
              ) : tooLong ? (
                <p role="status">Shorten the brief or remove replies to fit 16,000 characters.</p>
              ) : null)
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" size="sm" disabled={busy} onClick={() => close()}>
                {done ? 'Stay here' : 'Cancel'}
              </Button>
              {done ? (
                <Button size="sm" disabled={busy} onClick={() => open(flow.receipt)}>
                  {busy ? <Spinner /> : <ArrowUpRight />}Open fix
                </Button>
              ) : (
                <Button size="sm" disabled={busy || !enabled} onClick={save}>
                  {busy ? <Spinner /> : <GitBranchPlus />}
                  {busy
                    ? 'Preparing…'
                    : flow.phase === 'recovered'
                      ? 'Finish saving'
                      : flow.phase === 'refused'
                        ? 'Retry same brief'
                        : 'Create worktree'}
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
