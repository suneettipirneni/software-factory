import { useEffect, useReducer, useState } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  GitBranch,
  GitCommitHorizontal,
  RefreshCw,
  Network,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { WorkspacePage, WorkspaceToolbar } from '@/components/ui/workspace'
import { Alert, AlertDescription } from '@/components/ui/alert'
import type { BranchComparison, BranchRefs } from '../../shared/branchReview'
import type { BranchTopic } from '../../shared/branchTopic'
import { request } from './storage'
import { branchFlow, currentBase, initialBranch, shortRef } from './branchFlow'
import { BranchWorkspace } from './BranchWorkspace'
import type { BranchTarget } from './BranchActions'
import type { Draft } from './library'
import './branchReview.css'

function BasePicker({
  refs,
  value,
  pick,
}: {
  refs: BranchRefs
  value?: string
  pick: (base: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className="branch-picker"
          title={value ?? 'Select comparison base'}
        >
          <GitBranch />
          <span className="truncate">{value ? 'Base: ' + shortRef(value) : 'Choose base'}</span>
          <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(24rem,calc(100vw-2rem))] p-0">
        <Command label="Comparison base">
          <CommandInput placeholder="Find a base branch…" aria-label="Find a base branch" />
          <CommandList>
            <CommandEmpty>No matching branches</CommandEmpty>
            {refs.refs.map(({ ref, oid }) => (
              <CommandItem
                key={ref}
                value={ref}
                keywords={[oid]}
                data-checked={value === ref}
                onSelect={() => {
                  pick(ref)
                  setOpen(false)
                }}
              >
                {ref.startsWith('refs/remotes/') ? <Network /> : <GitBranch />}
                <span className="min-w-0 flex-1 truncate" title={ref}>
                  {shortRef(ref)}
                </span>
                <code className="text-xs text-muted-foreground">{oid.slice(0, 8)}</code>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
        {refs.omitted > 0 && <small className="px-2 pb-2">{refs.omitted} refs omitted</small>}
      </PopoverContent>
    </Popover>
  )
}

export function BranchReview({
  initial,
  target,
  start,
  close,
}: {
  initial?: BranchTopic
  target?: BranchTarget
  start: (draft: Draft) => void
  close: () => void
}) {
  const [state, send] = useReducer(branchFlow, initial, initialBranch)
  useEffect(() => {
    if (state.phase !== 'loading' && state.phase !== 'comparing') return
    const controller = new AbortController()
    const failed = (e: Error) => {
      if (!controller.signal.aborted) send({ type: 'failed', request: state, message: e.message })
    }
    if (state.phase === 'loading')
      request<BranchRefs>('branch-review', { action: 'refs' }, controller.signal).then(
        (refs) => send({ type: 'loaded', request: state, refs }),
        failed,
      )
    else
      request<BranchComparison>(
        'branch-review',
        { action: 'compare', ...state.selection },
        controller.signal,
      ).then((data) => send({ type: 'compared', request: state, data }), failed)
    return () => controller.abort()
  }, [state])
  const refs = 'refs' in state ? state.refs : undefined
  const busy = state.phase === 'loading' || state.phase === 'comparing'
  const refresh = () => send({ type: 'refresh' })
  return (
    <WorkspacePage flush className="working-tree branch-review">
      <WorkspaceToolbar as="header">
        <Button size="sm" variant="ghost" onClick={close}>
          <ArrowLeft />
          Working tree
        </Button>
        <h2>Compare branch</h2>
        {!!refs?.refs.length && state.phase !== 'stale' && (
          <BasePicker
            refs={refs}
            value={currentBase(state)}
            pick={(ref) => send({ type: 'base', ref })}
          />
        )}
        {refs && (
          <div className="branch-head" title={refs.branch + ' · ' + refs.head}>
            <GitBranch />
            <bdi className="truncate">{shortRef(refs.branch)}</bdi>
            <GitCommitHorizontal />
            <code>{refs.head.slice(0, 9)}</code>
          </div>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={busy}
          onClick={refresh}
          aria-label="Refresh branches"
          title="Refresh branches"
        >
          <RefreshCw className={busy ? 'motion-safe:animate-spin' : undefined} />
        </Button>
      </WorkspaceToolbar>
      {busy && (
        <div role="status" className="grid gap-3 p-3 text-sm text-muted-foreground">
          {state.phase === 'loading'
            ? 'Loading local branches…'
            : 'Reading commits and changed paths…'}
          <Skeleton className="h-10" />
          <Skeleton className="h-40" />
        </div>
      )}
      {state.phase === 'choose' && (
        <Empty>
          <EmptyTitle>
            {state.refs.refs.length ? 'Choose a base branch' : 'No other branches found'}
          </EmptyTitle>
          <EmptyDescription>
            Compare committed changes from the common ancestor to this checkout’s HEAD. Only local
            and cached remote branches are available.
          </EmptyDescription>
        </Empty>
      )}
      {state.phase === 'failed' && (
        <Alert variant="destructive">
          <AlertDescription>
            {state.message}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={refresh}>
                Retry
              </Button>
              {state.pinned && (
                <Button variant="outline" size="sm" onClick={() => send({ type: 'latest' })}>
                  Compare current checkout
                </Button>
              )}
            </div>
          </AlertDescription>
        </Alert>
      )}
      {state.phase === 'stale' && (
        <Empty>
          <EmptyTitle>Saved comparison is out of date</EmptyTitle>
          <EmptyDescription>
            The selection refers to {shortRef(state.pinned.branch)} at{' '}
            {state.pinned.head.slice(0, 10)} against {shortRef(state.pinned.base)} at{' '}
            {state.pinned.tip.slice(0, 10)}. The refs or selected files no longer match. A new
            comparison starts with the entire branch.
          </EmptyDescription>
          <Button onClick={() => send({ type: 'latest' })}>Compare current checkout</Button>
        </Empty>
      )}
      {state.phase === 'ready' && (
        <BranchWorkspace
          data={state.data}
          selected={state.selected}
          select={(ids) => send({ type: 'select', ids })}
          target={target}
          start={start}
          refresh={refresh}
        />
      )}
    </WorkspacePage>
  )
}
