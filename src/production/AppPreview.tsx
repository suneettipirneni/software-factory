import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { ReviewPreview, type PreviewActions } from './ReviewPreview'
import { request } from '../workspace/storage'
import { frameSource } from '../../shared/production/preview'

type Target = { ticket: string; commit: string }
type State =
  { phase: 'opening' } | { phase: 'ready'; source: string } | { phase: 'failed'; error: string }

function RunningApp({ ticket, commit }: Target) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [state, set] = useState<State>({ phase: 'opening' })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const target = { ticket, commit, session: crypto.randomUUID() }
    const endpoint = 'production/preview'
    const fail = (error: unknown) => {
      if (!signal.aborted)
        set({
          phase: 'failed',
          error: error instanceof Error ? error.message : 'Restart the preview to reconnect.',
        })
    }
    const expire = window.setTimeout(
      () => fail(Error('The preview has ended. Restart to try again.')),
      300000,
    )
    function receive(event: MessageEvent) {
      const outer = frame.current?.contentWindow
      const port = event.ports[0]
      if (
        !port ||
        !outer ||
        !event.source ||
        event.source !== outer.frames[0] ||
        event.origin !== 'null' ||
        event.data?.kind !== 'factory-api'
      )
        return
      void request(endpoint, { ...target, type: 'fetch', request: event.data.request }, signal)
        .then((result) => {
          if (!signal.aborted) port.postMessage(result)
        })
        .catch(fail)
        .finally(() => port.close())
    }
    window.addEventListener('message', receive)
    void request<{ html: string }>(endpoint, { ...target, type: 'open' }, signal)
      .then(({ html }) => {
        if (!signal.aborted) set({ phase: 'ready', source: frameSource(html, true) })
      })
      .catch(fail)
    return () => {
      clearTimeout(expire)
      controller.abort()
      window.removeEventListener('message', receive)
      void request(endpoint, { ...target, type: 'close' }).catch(() => {})
    }
  }, [ticket, commit])
  if (state.phase === 'opening')
    return (
      <div className="flex items-center justify-center gap-2 text-muted-foreground" role="status">
        <LoaderCircle className="size-4 animate-spin" />
        Starting the app…
      </div>
    )
  if (state.phase === 'failed')
    return (
      <p className="m-auto text-sm" role="alert">
        {state.error}
      </p>
    )
  return (
    <iframe
      ref={frame}
      title="Running app"
      sandbox="allow-scripts allow-forms"
      referrerPolicy="no-referrer"
      className="h-full w-full border-0 bg-white"
      srcDoc={state.source}
    />
  )
}
export function AppPreview({ ticket, commit, ...actions }: Target & PreviewActions) {
  return (
    <ReviewPreview backend {...actions}>
      {(version) => <RunningApp key={commit + version} ticket={ticket} commit={commit} />}
    </ReviewPreview>
  )
}
