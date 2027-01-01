import { DesktopControl } from './DesktopControl'
import { useEffect, useRef, useState } from 'react'
import { AppWindow, LoaderCircle, Plus, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { DesktopComputer, ComputerAccess as Grants } from '../../shared/computer'

type Apps = Grants['apps']
type Request = { type: 'status' } | { type: 'choose' } | { type: 'revoke'; id: string }
type State =
  | { phase: 'pending'; request: Request; apps?: Apps }
  | { phase: 'ready'; apps: Apps }
  | { phase: 'failed'; apps?: Apps; message: string }

export function ComputerAccess({
  checkoutId,
  bridge,
  project,
}: {
  checkoutId: string
  bridge: DesktopComputer
  project: string
}) {
  const [state, set] = useState<State>({ phase: 'pending', request: { type: 'status' } })
  const active = useRef<Request | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const revealed = useRef(false)

  // A cancelled picker returns the unchanged list. Only the host confirms grants.
  async function send(request: Request, apps?: Apps) {
    if (active.current || (request.type !== 'status' && (state.phase !== 'ready' || !apps))) return
    if (request.type === 'revoke' && !apps?.some((app) => app.id === request.id)) return
    active.current = request
    set({ phase: 'pending', request, apps })
    try {
      const result =
        request.type === 'revoke'
          ? await bridge.revoke(checkoutId, request.id)
          : await bridge[request.type](checkoutId)
      if (active.current === request) set({ phase: 'ready', apps: result.apps })
    } catch (error) {
      if (active.current === request)
        set({
          phase: 'failed',
          apps,
          message: error instanceof Error ? error.message : 'Could not verify app access.',
        })
    } finally {
      if (active.current === request) active.current = null
    }
  }

  useEffect(() => {
    // macOS may keep this window mounted after the host clears its grants.
    function refresh() {
      if (document.visibilityState === 'visible') void send({ type: 'status' })
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      active.current = null
    }
  }, [checkoutId, bridge])

  useEffect(() => {
    if (revealed.current || state.phase === 'pending') return
    revealed.current = true
    panel.current?.scrollIntoView({ block: 'nearest' })
  }, [state.phase])

  const pending = state.phase === 'pending' ? state.request : undefined
  return (
    <div ref={panel}>
      <div className="preference">
        <span className="min-w-0 wrap-anywhere">
          <strong>Apps agents can open</strong>
          <small>
            Only for <bdi>{project}</bdi>, until you close this workspace.
          </small>
        </span>
        <Button
          type="button"
          size="sm"
          disabled={state.phase !== 'ready'}
          onClick={() => send({ type: 'choose' }, state.apps)}
        >
          {pending?.type === 'choose' ? (
            <LoaderCircle className="motion-safe:animate-spin" />
          ) : (
            <Plus />
          )}
          {pending?.type === 'choose' ? 'Choosing…' : 'Allow app…'}
        </Button>
      </div>
      <div className="grid gap-1 text-xs">
        {state.phase === 'failed' && (
          <div role="alert" className="flex items-center justify-between gap-2 py-2">
            <span className="wrap-anywhere text-warning">
              {state.message} {state.apps && 'Showing the last known list.'}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => send({ type: 'status' }, state.apps)}
            >
              Refresh
            </Button>
          </div>
        )}
        <div role="status" className="text-muted-foreground">
          {pending?.type === 'status'
            ? 'Checking app access…'
            : pending?.type === 'choose'
              ? 'Choose an installed app in the macOS picker.'
              : state.phase === 'ready' && !state.apps.length
                ? 'No launch permissions.'
                : null}
        </div>
        {!!state.apps?.length && (
          <ul className="divide-y border-y">
            {state.apps.map((app) => (
              <li key={app.id} className="flex items-center gap-2 px-1 py-2">
                <AppWindow className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <bdi className="min-w-0 flex-1 text-[13px] font-medium wrap-anywhere">
                  {app.name}
                </bdi>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={'Revoke access to ' + app.name}
                  disabled={state.phase !== 'ready'}
                  onClick={() => send({ type: 'revoke', id: app.id }, state.apps)}
                >
                  {pending?.type === 'revoke' && pending.id === app.id ? 'Revoking…' : 'Revoke'}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 flex items-start gap-2 px-1 text-xs leading-5 text-muted-foreground">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
          These grants only launch apps. They give no screen access, clicks, commands or file
          access.
        </p>
        {bridge.control && (
          <DesktopControl control={bridge.control} project={project} checkoutId={checkoutId} />
        )}
        <details className="mt-1 px-1 text-xs leading-5">
          <summary className="cursor-pointer rounded-sm font-medium text-foreground hover:underline">
            macOS permissions guide
          </summary>
          <div className="mt-2 grid gap-2 text-muted-foreground">
            <p>
              To launch an app, choose <strong>Allow app…</strong> above, select it from
              Applications and confirm <strong>Allow opening</strong>. Ask the team to open it by
              name. Use
              <strong> Revoke</strong> to prevent future launches.
            </p>
            <p>
              No extra macOS permissions are needed to launch apps. For launch only, you can leave
              these controls off for Factory under{' '}
              <strong>Apple menu → System Settings → Privacy &amp; Security</strong>. Each link
              opens Apple’s guide.
            </p>
            <ul className="list-disc pl-4">
              <li>
                <a
                  className="underline underline-offset-2"
                  href="https://support.apple.com/guide/mac-help/mchl07817563/mac"
                  target="_blank"
                  rel="noreferrer"
                >
                  Automation
                </a>{' '}
                lets one app control another.
              </li>
              <li>
                <a
                  className="underline underline-offset-2"
                  href="https://support.apple.com/guide/mac-help/mh43185/mac"
                  target="_blank"
                  rel="noreferrer"
                >
                  Accessibility
                </a>{' '}
                allows interaction with the interface.
              </li>
              <li>
                <a
                  className="underline underline-offset-2"
                  href="https://support.apple.com/guide/mac-help/mchld6aa7d23/mac"
                  target="_blank"
                  rel="noreferrer"
                >
                  Screen &amp; System Audio Recording
                </a>{' '}
                permits capture of screen content or audio.
              </li>
            </ul>
            <p>
              If opening fails, launch the app from Finder once, then select it again here. Closing
              Factory’s window clears access. An app update may also require a fresh selection.
            </p>
          </div>
        </details>
      </div>
    </div>
  )
}
