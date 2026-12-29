import { createRoot } from 'react-dom/client'
import { FolderSync, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription, EmptyMedia } from '@/components/ui/empty'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import './style.css'
import App from './App'
import { connected, flushWrites, hydrate, workspaceId } from './workspace/storage'

type Startup = { phase: 'ready' } | { phase: 'unavailable' | 'changed'; message: string }

async function initialize(): Promise<Startup> {
  try {
    await hydrate()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Local runner unavailable.'
    const changed =
      /workspace changed|workspace identity|checkout is unavailable|database changed/i.test(message)
    return { phase: changed ? 'changed' : 'unavailable', message }
  }
  // Only a hydrated local document can flush edits for the desktop host.
  if (connected)
    Object.defineProperty(window, '__factoryFlushWrites', {
      value: flushWrites,
      configurable: true,
    })
  return { phase: 'ready' }
}

function StartupError({ state }: { state: Exclude<Startup, { phase: 'ready' }> }) {
  const changed = state.phase === 'changed'
  function openRoot() {
    // Clearing the fragment alone can leave this document bound to its old pin.
    history.replaceState(null, '', '/')
    location.reload()
  }
  return (
    <main className="grid h-dvh place-items-center overflow-auto">
      <Empty>
        <EmptyHeader role="alert">
          <EmptyMedia variant="icon">{changed ? <FolderSync /> : <Unplug />}</EmptyMedia>
          <EmptyTitle role="heading" aria-level={1}>
            {changed ? 'Workspace changed' : 'Cannot open Factory'}
          </EmptyTitle>
          <EmptyDescription className="break-words">
            {changed
              ? 'The checkout or local database has changed since this tab opened. You can open the current workspace or restart Factory with the original one.'
              : state.message}
          </EmptyDescription>
        </EmptyHeader>
        <div className="flex flex-wrap justify-center gap-2">
          {(changed || workspaceId !== 'root') && (
            <Button onClick={openRoot}>Open current workspace</Button>
          )}
          <Button variant={changed ? 'outline' : 'default'} onClick={() => location.reload()}>
            {changed ? 'Retry original' : 'Retry connection'}
          </Button>
        </div>
      </Empty>
    </main>
  )
}

// Electron owns the native buttons. Read their current geometry on each change,
// including reloads in full screen, rather than tracking a second toggle.
if (/Macintosh.* Electron\//.test(navigator.userAgent)) {
  const { windowControlsOverlay } = navigator as Navigator & {
    windowControlsOverlay?: EventTarget & { visible: boolean }
  }
  if (windowControlsOverlay) {
    const sync = () => {
      document.documentElement.dataset.titlebar = windowControlsOverlay.visible
        ? 'overlay'
        : 'fullscreen'
    }
    windowControlsOverlay.addEventListener('geometrychange', sync)
    sync()
  }
}

const state = await initialize()
createRoot(document.getElementById('root')!).render(
  state.phase === 'ready' ? (
    <TooltipProvider>
      <App />
      <Toaster theme="dark" />
    </TooltipProvider>
  ) : (
    <StartupError state={state} />
  ),
)
