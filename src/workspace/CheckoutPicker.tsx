import { CheckoutPreview } from './CheckoutPreview'
import { checkoutFlow } from './checkoutFlow'
import { distinctCheckoutPath } from './checkoutPath'
import { useEffect, useReducer, useRef, useState } from 'react'
import {
  Check,
  GitCompareArrows,
  FolderGit2,
  GitBranch,
  GitFork,
  Plus,
  RotateCw,
  Search,
} from 'lucide-react'
import type { ScopeList } from '../../shared/scopes'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog } from '../ui'
import { request, switchWorkspace } from './storage'
import './checkouts.css'

export function CheckoutPicker({ close }: { close: () => void }) {
  const [state, dispatch] = useReducer(checkoutFlow, { phase: 'loading' })
  const { phase, list, error } = state
  const [preview, inspect] = useState<string>()
  const [query, filter] = useState('')
  const [branch, type] = useState('')
  const generation = useRef(0)
  const creating = phase === 'creating'
  const busy = phase === 'loading' || phase === 'switching' || creating
  const current = list?.choices.find((t) => t.id === list.selected)
  const matches = list?.choices.filter((t) =>
    [t.path, t.branch].join(' ').toLowerCase().includes(query.toLowerCase()),
  )
  useEffect(() => {
    if (state.phase !== 'browse') inspect(undefined)
    const token = ++generation.current
    async function advance() {
      try {
        if (state.phase === 'loading') {
          const list = await request<ScopeList>('projects', { action: 'list' })
          if (token === generation.current) dispatch({ type: 'loaded', list })
        } else if (state.phase === 'creating') {
          const list = await request<ScopeList>('projects', {
            action: 'create',
            branch,
            head: current?.head,
          })
          if (token === generation.current) {
            filter('')
            type('')
            dispatch({ type: 'created', list })
          }
        } else if (state.phase === 'switching') {
          await switchWorkspace(state.target, () => token === generation.current)
        }
      } catch (e) {
        if (token === generation.current)
          dispatch({ type: 'failure', message: (e as Error).message })
      }
    }
    void advance()
    return () => {
      generation.current++
    }
  }, [state, branch, current?.head])
  return (
    <Dialog
      title="Projects & worktrees"
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="checkout-panel">
        <div className="flex items-center gap-1.5">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <Input
            placeholder="Find a folder or branch…"
            aria-label="Filter checkouts"
            value={query}
            onChange={(e) => {
              inspect(undefined)
              filter(e.target.value)
            }}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            title="Refresh checkouts"
            disabled={busy}
            onClick={() => dispatch({ type: 'refresh' })}
          >
            <RotateCw />
          </Button>
        </div>
        <div className="checkout-list">
          {matches?.map((item) => {
            const active = item.id === list?.selected
            const distinct = distinctCheckoutPath(item, list?.choices ?? [])
            const Icon = item.main ? FolderGit2 : GitFork
            const expanded = phase === 'browse' && preview === item.id
            return (
              <div key={item.id}>
                <div className="checkout-row">
                  <Button
                    variant="ghost"
                    data-current={active}
                    aria-current={active ? 'true' : undefined}
                    title={item.path}
                    disabled={busy || phase === 'branch'}
                    onClick={() =>
                      active ? close() : dispatch({ type: 'switch', target: item.id })
                    }
                  >
                    <Icon />
                    <span className="min-w-0 flex-1">
                      <strong className="flex gap-2 items-center">
                        <span className="truncate">{item.name}</span>
                        {!!item.active && <small>{item.active} active</small>}
                      </strong>
                      <span className="checkout-path font-mono" data-distinct={!!distinct}>
                        <bdi dir="ltr" aria-hidden="true">
                          {distinct ?? item.path}
                        </bdi>
                        <span className="sr-only">{item.path}</span>
                      </span>
                      {item.branch && (
                        <span className="branch-detail">
                          <GitBranch />
                          {item.branch} · {item.head?.slice(0, 8) ?? 'No commits'}
                          {item.locked && !expanded ? ' · Locked' : ''}
                        </span>
                      )}
                    </span>
                    {active && <Check />}
                  </Button>
                  {item.branch && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      title="Preview Git status"
                      aria-label={'Preview Git status for ' + item.name + ' on ' + item.branch}
                      aria-expanded={expanded}
                      disabled={phase !== 'browse'}
                      onClick={() => inspect(expanded ? undefined : item.id)}
                    >
                      <GitCompareArrows />
                    </Button>
                  )}
                </div>
                {expanded && <CheckoutPreview item={item} />}
              </div>
            )
          })}
          {matches?.length === 0 && <p>No matching checkouts.</p>}
          {busy && (
            <p role="status">
              {phase === 'loading'
                ? 'Finding projects…'
                : creating
                  ? 'Creating worktree…'
                  : 'Opening checkout…'}
            </p>
          )}
        </div>
        {error && (
          <p role="alert" className="text-red-300">
            {error}
          </p>
        )}
        {current?.head && !/^0+$/.test(current.head) ? (
          phase === 'branch' || creating ? (
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                dispatch({ type: 'create' })
              }}
            >
              <label htmlFor="new-branch">
                Create a branch from {current.branch} · {current.head.slice(0, 8)}
              </label>
              <Input
                id="new-branch"
                disabled={busy}
                placeholder="feature/navigation"
                aria-label="New branch"
                maxLength={80}
                autoFocus
                required
                value={branch}
                onChange={(e) => type(e.target.value)}
              />
              <p>
                Factory creates a separate Git checkout in ~/.software-factory/worktrees.
                Uncommitted changes stay here.
              </p>
              <div className="flex justify-end gap-1.5">
                <Button
                  variant="ghost"
                  type="button"
                  disabled={busy}
                  onClick={() => dispatch({ type: 'cancel' })}
                >
                  Cancel
                </Button>
                <Button disabled={busy || !branch.trim()}>Create & switch</Button>
              </div>
            </form>
          ) : (
            <Button variant="outline" disabled={busy} onClick={() => dispatch({ type: 'branch' })}>
              <Plus />
              New worktree
            </Button>
          )
        ) : (
          !busy && list && <p>Select a Git repository with a commit to create a worktree.</p>
        )}
        <p>
          Sessions, teams and history stay with each checkout. Running jobs continue when you
          switch.
        </p>
      </div>
    </Dialog>
  )
}
