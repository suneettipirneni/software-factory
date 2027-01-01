import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { GroupImperativeHandle } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'

type Mode = 'overview' | 'session' | 'focus' | 'closed'
export function SplitView({
  mode,
  children,
  dock,
}: {
  mode: Mode
  children: ReactNode
  dock: ReactNode
}) {
  const group = useRef<GroupImperativeHandle>(null)
  const frame = useRef<HTMLDivElement>(null)
  const widths = useRef({ overview: 30, session: 38, closed: 0, focus: 100 })
  const initialDock = useRef(widths.current[mode])
  const open = mode === 'overview' || mode === 'session'
  useLayoutEffect(() => {
    const root = frame.current!
    // On phones the group uses display: contents. Reapply its mode when the
    // panel boxes return, including navigation that happened while stacked.
    const desktop = window.matchMedia('(min-width: 761px)')
    let raf = 0
    let timer: number | undefined
    function arrange() {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      if (!desktop.matches) {
        delete root.dataset.moving
        return
      }
      root.dataset.moving = 'true'
      const width = widths.current[mode]
      raf = requestAnimationFrame(() =>
        group.current?.setLayout({ stage: 100 - width, dock: width }),
      )
      timer = window.setTimeout(() => delete root.dataset.moving, 300)
    }
    arrange()
    desktop.addEventListener('change', arrange)
    return () => {
      desktop.removeEventListener('change', arrange)
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    }
  }, [mode])
  return (
    <ResizablePanelGroup
      groupRef={group}
      elementRef={frame}
      orientation="horizontal"
      className="workspace-split"
      data-mode={mode}
      onLayoutChanged={(layout) => {
        if (
          open &&
          frame.current?.dataset.moving !== 'true' &&
          layout.dock > 0 &&
          layout.dock < 100
        )
          widths.current[mode] = layout.dock
      }}
    >
      <ResizablePanel
        id="stage"
        defaultSize={100 - initialDock.current + '%'}
        minSize={open ? '32%' : 0}
        className="stage-pane"
      >
        {children}
      </ResizablePanel>
      <ResizableHandle
        aria-label="Resize workspace"
        disabled={!open}
        className="split-grip"
        onPointerDown={() => {
          if (frame.current) delete frame.current.dataset.moving
        }}
      />
      <ResizablePanel
        id="dock"
        defaultSize={initialDock.current + '%'}
        minSize={open ? '345px' : 0}
        className="dock-pane"
      >
        {dock}
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
