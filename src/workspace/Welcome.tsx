import { useEffect, useReducer, useState } from 'react'
import {
  ArrowUpRight,
  ClipboardCheck,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Layers,
  MessagesSquare,
  RotateCw,
} from 'lucide-react'
import { toast } from 'sonner'
import type { ScopeList } from '../../shared/scopes'
import { checkoutFlow } from './checkoutFlow'
import { request, switchWorkspace, workspaceId } from './storage'
import './welcome.css'

import { preference, showWelcome, recentIds } from './recentCheckouts'

type Actions = {
  project?: string
  pending: number
  review: () => void
  team: () => void
  browse: () => void
  floor: () => void
}

export function Welcome({ project, pending, review, team, browse, floor }: Actions) {
  const [show, setShow] = useState(showWelcome)
  const [recent] = useState(recentIds)
  const [state, dispatch] = useReducer(checkoutFlow, { phase: 'loading' })
  const { list, error, phase } = state
  useEffect(() => {
    const controller = new AbortController()
    const current = () => !controller.signal.aborted
    async function advance() {
      try {
        if (state.phase === 'loading') {
          const list = await request<ScopeList>('projects', { action: 'list' }, controller.signal)
          if (current()) dispatch({ type: 'loaded', list })
        } else if (state.phase === 'switching') {
          await switchWorkspace(state.target, current, { team: true })
        }
      } catch (e) {
        if (current()) dispatch({ type: 'failure', message: (e as Error).message })
      }
    }
    void advance()
    return () => controller.abort()
  }, [state])

  const choices = list?.choices ?? []
  // Local history orders the runner's live list. Removed checkouts are never offered.
  const available = new Map(choices.map((c) => [c.id, c]))
  const ids = new Set([workspaceId, ...recent, ...available.keys()])
  const rows = [...ids].flatMap((id) => available.get(id) ?? []).slice(0, 5)
  const switching = phase === 'switching'
  return (
    <div className="welcome">
      <div className="welcome-body">
        <div className="welcome-brand">
          <img src="/factory.svg" width="48" height="48" alt="" />
          <h1>Software Factory</h1>
        </div>
        {project && (
          <p className="welcome-intro">
            Talk to your team about <strong>{project}</strong>.
          </p>
        )}
        <div className="welcome-columns">
          <section>
            <h2>Start</h2>
            <button onClick={team}>
              <MessagesSquare /> Open Team chat
            </button>
            {pending > 0 && (
              <button onClick={review}>
                <ClipboardCheck />
                {pending === 1 ? '1 item needs review' : pending + ' items need review'}
              </button>
            )}
            <button onClick={browse} disabled={switching}>
              <FolderOpen /> Open checkout…
            </button>
            <button onClick={floor}>
              <Layers /> Open Factory floor
            </button>
          </section>
          <section>
            <h2>Team chats by checkout</h2>
            {phase === 'loading' && <p role="status">Loading checkouts…</p>}
            {error && (
              <>
                <p role="alert">{error}</p>
                <button onClick={() => dispatch({ type: 'refresh' })}>
                  <RotateCw /> Retry
                </button>
              </>
            )}
            {rows.map((c) => (
              <button
                key={c.id}
                className="welcome-checkout"
                disabled={phase !== 'browse'}
                title={c.path}
                onClick={
                  c.id === list?.selected ? team : () => dispatch({ type: 'switch', target: c.id })
                }
              >
                <FolderGit2 />
                <span>
                  <strong>{c.name}</strong>
                  <small>{c.path}</small>
                  {(c.branch || c.head) && (
                    <small>
                      <GitBranch />
                      {c.branch || c.head?.slice(0, 8)}
                    </small>
                  )}
                </span>
                {switching && state.target === c.id ? (
                  <small role="status">Opening…</small>
                ) : c.id === list?.selected ? (
                  <small>Current</small>
                ) : recent.includes(c.id) ? (
                  <small>Recent</small>
                ) : (
                  <ArrowUpRight />
                )}
              </button>
            ))}
            {choices.length > rows.length && (
              <button onClick={browse} disabled={switching}>
                View all checkouts
              </button>
            )}
          </section>
        </div>
      </div>
      <label>
        <input
          type="checkbox"
          checked={show}
          onChange={(e) => {
            const next = e.currentTarget.checked
            try {
              localStorage.setItem(preference, next ? '0' : '1')
              setShow(next)
            } catch {
              toast.error('Could not save the startup preference.')
            }
          }}
        />
        Show welcome on startup
      </label>
    </div>
  )
}
