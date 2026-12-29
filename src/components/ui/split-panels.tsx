import { Children, Fragment, useRef, type ReactNode } from 'react'
import { useDefaultLayout, useGroupRef } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import './split-panels.css'
type Pane = readonly [label: string, percent: number, minimumPx: number]
export function SplitPanels({
  name,
  spec,
  children,
}: {
  name: string
  spec: readonly Pane[]
  children: ReactNode
}) {
  const panes = Children.toArray(children)
  const ids = spec.map((_, i) => name + '-' + i)
  const ref = useGroupRef()
  const element = useRef<HTMLDivElement>(null)
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: 'factory.split.' + name,
    panelIds: ids,
    onlySaveAfterUserInteractions: true,
  })
  if (panes.length !== spec.length) return <>{children}</>
  function move(animated: boolean) {
    if (element.current) element.current.dataset.animate = String(animated)
  }
  function reset() {
    move(true)
    const layout = Object.fromEntries(spec.map(([, percent], i) => [ids[i], percent]))
    ref.current?.setLayout(layout)
    onLayoutChanged(layout, { isUserInteraction: true })
  }
  return (
    <ResizablePanelGroup
      className="inner-group"
      data-space={name}
      groupRef={ref}
      elementRef={element}
      defaultLayout={defaultLayout}
      onLayoutChanged={onLayoutChanged}
      orientation="horizontal"
    >
      {panes.map((pane, i) => {
        const [title, width, min] = spec[i]
        return (
          <Fragment key={ids[i]}>
            {i > 0 && (
              <ResizableHandle
                className="editor-grip"
                aria-label={'Resize ' + (i === 1 ? spec[0][0] : title)}
                title="Drag to resize · Double-click to reset"
                onPointerDown={() => move(false)}
                onDoubleClick={reset}
                onKeyDown={(e) => {
                  move(true)
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    reset()
                  }
                }}
              />
            )}
            <ResizablePanel
              id={ids[i]}
              defaultSize={width + '%'}
              minSize={min}
              className="editor-pane"
            >
              {pane}
            </ResizablePanel>
          </Fragment>
        )
      })}
    </ResizablePanelGroup>
  )
}
