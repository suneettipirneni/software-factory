import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Monitor, Square } from 'lucide-react'
import type { DesktopComputer, DesktopStatus } from '../../shared/computer'

type Action = 'check' | 'start' | 'stop'
type State =
  | { phase: 'checking'; status?: DesktopStatus }
  | { phase: 'stopping' }
  | { phase: 'ready'; status: DesktopStatus }
  | { phase: 'requesting'; action: 'start' | 'stop'; status: DesktopStatus }
  | { phase: 'failed'; message: string }

export function DesktopControl({
  checkoutId,
  project,
  control,
}: {
  checkoutId: string
  project: string
  control: NonNullable<DesktopComputer['control']>
}) {
  const [state, set] = useState<State>({ phase: 'checking' })
  const active = useRef<{ action: Action } | null>(null)
  const status = 'status' in state ? state.status : undefined
  const expires = status?.expiresAt
  async function send(action: Action) {
    if (active.current && (action !== 'stop' || active.current.action !== 'check')) return
    if (action === 'start' && state.phase !== 'ready') return
    const token = { action }
    active.current = token
    if (action === 'check')
      set((previous) => ({
        phase: 'checking',
        status: 'status' in previous ? previous.status : undefined,
      }))
    if (action === 'stop' && !status) set({ phase: 'stopping' })
    if (status && action !== 'check') set({ phase: 'requesting', action, status })
    try {
      const next = await control(checkoutId, action)
      if (active.current === token) set({ phase: 'ready', status: next })
    } catch (error) {
      if (active.current === token)
        set({
          phase: 'failed',
          message: error instanceof Error ? error.message : 'Could not check control.',
        })
    } finally {
      if (active.current === token) active.current = null
    }
  }
  useEffect(() => {
    const refresh = () => void send('check')
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active.current = null
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [checkoutId, control])
  useEffect(() => {
    if (!expires) return
    const timer = window.setInterval(() => void send('check'), 2000)
    return () => window.clearInterval(timer)
  }, [checkoutId, control, expires])
  return (
    <section
      aria-label="Full computer access"
      className="mt-4 grid gap-2 rounded-lg border p-3 text-xs leading-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="flex items-center gap-2 text-[13px]">
          <Monitor aria-hidden className="size-4" />
          Full computer access
        </strong>
        <span role="status" className={expires ? 'text-warning' : 'text-muted-foreground'}>
          {expires
            ? 'On until ' +
              new Date(expires).toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
                second: '2-digit',
              })
            : state.phase === 'checking'
              ? 'Checking…'
              : status
                ? 'Off'
                : state.phase === 'failed'
                  ? 'Unknown'
                  : 'Checking…'}
        </span>
      </div>
      <p className="wrap-anywhere text-muted-foreground">
        New workspace-write jobs in <bdi>{project}</bdi> can send your entire main screen to Codex,
        including private windows. Approve each foreground app once to allow clicks, typing, keys
        and scrolling. This can change files and accounts outside the project.
      </p>
      {status && (
        <>
          <div className="grid gap-1 border-y py-2">
            {(
              [
                ['Screen Recording', status.screen],
                ['Accessibility', status.accessibility],
              ] as const
            ).map(([label, allowed]) => (
              <div className="flex justify-between gap-2" key={label}>
                <span>{label}</span>
                <span className={allowed ? 'text-foreground' : 'text-muted-foreground'}>
                  {allowed ? 'Allowed' : 'Required'}
                </span>
              </div>
            ))}
          </div>
          {(!status.screen || !status.accessibility) && (
            <p className="text-muted-foreground">
              In System Settings → Privacy &amp; Security, add Factory under Screen &amp; System
              Audio Recording and Accessibility. Reopen Factory if prompted.
            </p>
          )}
          {!!expires && status.approvedCount !== undefined && (
            <p>Apps approved for input this session · {status.approvedCount}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={expires ? 'destructive' : 'default'}
              disabled={
                state.phase === 'requesting' ||
                (!expires && (state.phase !== 'ready' || !status.screen || !status.accessibility))
              }
              onClick={() => send(expires ? 'stop' : 'start')}
            >
              {expires && <Square />}
              {state.phase === 'requesting'
                ? state.action === 'start'
                  ? 'Confirm on Mac…'
                  : 'Stopping…'
                : expires
                  ? 'Stop control'
                  : 'Allow for 10 minutes…'}
            </Button>
            {!expires && (
              <Button
                size="sm"
                variant="outline"
                disabled={state.phase !== 'ready'}
                onClick={() => send('check')}
              >
                Recheck permissions
              </Button>
            )}
          </div>
        </>
      )}
      {!status && (
        <Button
          size="sm"
          variant="destructive"
          className="w-fit"
          disabled={state.phase === 'stopping'}
          onClick={() => send('stop')}
        >
          <Square />
          {state.phase === 'stopping' ? 'Stopping…' : 'Stop control'}
        </Button>
      )}
      {state.phase === 'failed' && (
        <div role="alert" className="wrap-anywhere">
          {state.message}{' '}
          <Button size="sm" variant="outline" onClick={() => send('check')}>
            Check again
          </Button>
        </div>
      )}
      <p className="text-muted-foreground">
        Stop anytime from the Mac menu bar. Closing this workspace also ends control. Launch
        permissions are separate.
      </p>
    </section>
  )
}
