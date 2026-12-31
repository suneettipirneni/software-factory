import { useEffect, useRef, useState } from 'react'
import { AppWindow, RotateCcw, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
  DialogHeader,
} from '@/components/ui/dialog'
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
      className="h-full w-full rounded-md border bg-white"
      srcDoc={state.source}
    />
  )
}
export function AppPreview({ ticket, commit }: Target) {
  const [version, restart] = useState(0)
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="w-fit">
          <AppWindow />
          Try app
        </Button>
      </DialogTrigger>
      <DialogContent className="grid-rows-[auto_minmax(0,1fr)] h-[min(92dvh,980px)] sm:max-w-[min(96vw,1320px)]">
        <DialogHeader className="pr-7">
          <div className="flex flex-wrap items-center gap-3">
            <DialogTitle>App preview</DialogTitle>
            <Button variant="ghost" size="xs" onClick={() => restart((v) => v + 1)}>
              <RotateCcw />
              Restart
            </Button>
          </div>
          <DialogDescription>
            Try this version with sample data for five minutes. Closing or restarting discards this
            private SQLite database.
          </DialogDescription>
        </DialogHeader>
        {open && <RunningApp key={commit + version} ticket={ticket} commit={commit} />}
      </DialogContent>
    </Dialog>
  )
}
