import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CircleAlert, CircleCheck, LoaderCircle, LockKeyhole, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Checkout, CheckoutStatus } from '../../shared/scopes'
import { request } from './storage'

type Preview =
  | { phase: 'loading' }
  | { phase: 'failed'; message: string }
  | { phase: 'ready'; status: CheckoutStatus }

// The picker mounts one keyed preview at a time. Refreshing the list, filtering
// away the row or starting a switch retires the outstanding response.
export function CheckoutPreview({ item }: { item: Checkout }) {
  const [state, set] = useState<Preview>({ phase: 'loading' })
  const { id, branch, head } = item
  const preview = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    // A result can expand below the fold even when its trigger was fully visible.
    const panel = preview.current
    if (!panel) return
    const reveal = () => panel.scrollIntoView({ block: 'nearest' })
    const observer = new ResizeObserver(reveal)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [state.phase])
  useEffect(() => {
    if (state.phase !== 'loading') return
    let current = true
    void request<CheckoutStatus>('checkout-status', { id, branch, head: head ?? null })
      .then((status) => {
        if (!current) return
        if (status.id !== id || status.branch !== branch || status.head !== (head ?? null))
          throw Error('Checkout changed. Refresh checkouts.')
        set({ phase: 'ready', status })
      })
      .catch((error) => {
        if (current) set({ phase: 'failed', message: error.message })
      })
    return () => {
      current = false
    }
  }, [state.phase, id, branch, head])

  if (state.phase === 'loading')
    return (
      <section ref={preview} className="checkout-preview flex items-center gap-2" role="status">
        <LoaderCircle className="size-3.5 animate-spin" />
        Checking Git status…
      </section>
    )
  const retry = (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      title="Refresh Git status"
      aria-label="Refresh Git status"
      onClick={() => set({ phase: 'loading' })}
    >
      <RotateCw />
    </Button>
  )
  if (state.phase === 'failed')
    return (
      <section ref={preview} className="checkout-preview flex items-center gap-2" role="alert">
        <span className="flex-1 text-amber-300">{state.message}</span>
        {retry}
      </section>
    )
  const { tracking, staged, unstaged, untracked, conflicts, locked } = state.status
  const dirty = !!(staged || unstaged || untracked || conflicts)
  const Icon = dirty ? CircleAlert : CircleCheck
  return (
    <section ref={preview} className="checkout-preview" aria-label="Git status" aria-live="polite">
      <div className="flex items-center gap-1.5">
        <Icon
          className={`size-3.5 ${conflicts ? 'text-red-300' : dirty ? 'text-amber-300' : 'text-emerald-300'}`}
        />
        <strong className="flex-1">
          {conflicts ? 'Merge conflicts' : dirty ? 'Local changes' : 'Clean working tree'}
        </strong>
        {locked && (
          <span className="flex items-center gap-1 text-muted-foreground">
            <LockKeyhole className="size-3" />
            Locked
          </span>
        )}
        {retry}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 my-1.5">
        {Object.entries({
          Staged: staged,
          Unstaged: unstaged,
          Untracked: untracked,
          Conflicts: conflicts,
        }).map(([name, count]) => (
          <div className="flex justify-between" key={name}>
            <dt className="text-muted-foreground">{name}</dt>
            <dd className={`font-mono ${name === 'Conflicts' && count ? 'text-red-300' : ''}`}>
              {count}
            </dd>
          </div>
        ))}
      </dl>
      <p title="Based on local Git references. No fetch was performed.">
        {tracking.phase === 'tracked' ? (
          <>
            <span className="font-mono">{tracking.upstream}</span> ·{' '}
            <span className="inline-block text-foreground">
              {tracking.ahead} ahead · {tracking.behind} behind
            </span>
          </>
        ) : (
          <>Upstream unavailable{tracking.upstream && ' · ' + tracking.upstream}</>
        )}
      </p>
    </section>
  )
}
