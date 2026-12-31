import { useProjectWork } from '../production/ProjectWork'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { sessionCode } from '../../shared/sessionCode.ts'
import { useState, useLayoutEffect, useRef, lazy, Suspense } from 'react'
import { taskName } from '../tasks/identity'
import { commandLabel } from '../tasks/activity'
import {
  ChevronDown,
  MessagesSquare,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  ArrowLeft,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { points } from './markers'
import type { FloorProps, Zone } from './Floor'
import type { Task } from '../tasks/types'
import './phase.css'
const Log = lazy(() => import('../transcript/Log').then((m) => ({ default: m.Log })))
import { duration, outcome } from '../tasks/display'
export function PhasePicker({
  quiet,
  openTask,
  phase,
  focus,
  rows,
  pick,
  step,
  back,
  open,
  skin,
  friction,
}: {
  quiet: boolean
  openTask: (id: number) => void
  phase: Zone
  focus?: Task
  rows: Task[]
  pick: (id: number) => void
  step: (by: number) => void
  back: () => void
  open: () => void
} & Pick<FloorProps, 'skin' | 'friction'>) {
  const head = useRef<HTMLDivElement>(null)
  const [stream, toggle] = useState(true)
  useLayoutEffect(() => {
    const floor = head.current!.parentElement!
    let compact: boolean | undefined
    const observer = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.width <= 725
      if (next !== compact) toggle(!next)
      compact = next
    })
    observer.observe(floor)
    return () => observer.disconnect()
  }, [])
  const entry = focus?.entries.at(-1)
  const preview =
    entry?.kind === 'tool'
      ? commandLabel(entry.text)
      : entry?.kind === 'diff'
        ? 'Updated ' + entry.text
        : entry?.text.replace(/[*_`]/g, '')
  const point = points.find((p) => p.stage === phase)!
  const index = rows.findIndex((t) => t.id === focus?.id)
  const cycle = (by: number) => pick(rows[(index + by + rows.length) % rows.length].id)
  const { stations, openItem, desk } = useProjectWork()
  const work = stations.filter((item) => item.stage === phase)
  const first = work[0]
  const issue = phase === 'Friction'
  return (
    <>
      <div className="phase-head" ref={head}>
        <Button variant="outline" size="sm" onClick={back} title="Back to floor (Esc)">
          <ArrowLeft />
          Floor
        </Button>
        <div className="phase-steps">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous phase"
            title="Previous phase (←)"
            onClick={() => step(-1)}
          >
            <ChevronLeft />
          </Button>
          <strong aria-live="polite">
            <point.icon />
            {point.names[['Factory', 'Kitchen', 'Studio', 'Office'].indexOf(skin)]}
            <small>{issue ? friction : rows.length + work.length}</small>
          </strong>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next phase"
            title="Next phase (→)"
            onClick={() => step(1)}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      {!quiet && focus && phase !== 'Queued' && focus.entries.length > 0 && (
        <aside className="phase-stream" data-open={stream}>
          <Button
            size="sm"
            variant="ghost"
            title="Session stream"
            aria-expanded={stream}
            onClick={() => toggle(!stream)}
          >
            <MessagesSquare />
            <span className="truncate">{taskName(focus)}</span>
            <small>
              {focus.following ? 'Live chat' : focus.source === 'Demo' ? 'Demo chat' : 'Transcript'}
            </small>
            <ChevronDown />
          </Button>
          {!stream && (
            <Button
              variant="ghost"
              size="sm"
              className="stream-preview"
              onClick={() => toggle(true)}
            >
              <span className="truncate">{preview}</span>
            </Button>
          )}
          {stream && (
            <Suspense
              fallback={
                <small role="status" className="p-3">
                  Loading transcript…
                </small>
              }
            >
              <Log key={focus.id} task={focus} query="" openTask={openTask} />
            </Suspense>
          )}
        </aside>
      )}
      <div className="phase-picker">
        {rows.length > 1 && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous session"
            onClick={() => cycle(-1)}
          >
            <ChevronLeft />
          </Button>
        )}
        <div aria-live="polite" key={focus?.id || phase}>
          <small>
            {focus ? sessionCode(focus.id) + '  /  ' + (index + 1) + ' of ' + rows.length : phase}
          </small>
          <strong title={focus?.title}>
            {focus?.title ||
              first?.title ||
              (issue ? friction + ' open issues' : 'No sessions here')}
          </strong>
          {!focus && first && <span className="phase-agent truncate">{first.action}</span>}
          {focus && (
            <span
              className="phase-agent truncate"
              title={[taskName(focus), focus.model, focus.repo, focus.branch]
                .filter(Boolean)
                .join(' · ')}
            >
              {taskName(focus)} · {outcome(focus)} · {duration(focus.seconds)} · {focus.repo}
            </span>
          )}
        </div>
        {rows.length > 1 && (
          <Button variant="ghost" size="icon-sm" aria-label="Next session" onClick={() => cycle(1)}>
            <ChevronRight />
          </Button>
        )}
        {first &&
          (focus || work.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline">
                  Goals ({work.length})<ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {work.map((item) => (
                  <DropdownMenuItem
                    key={item.id}
                    disabled={desk.phase === 'writing'}
                    onSelect={() => openItem(item)}
                  >
                    {item.title} · {item.action}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button size="sm" disabled={desk.phase === 'writing'} onClick={() => openItem(first)}>
              Open goal
              <ArrowUpRight />
            </Button>
          ))}
        {(focus || issue) && (
          <Button
            size="sm"
            aria-label={issue ? 'Issues · Open friction' : 'Open session'}
            onClick={open}
          >
            {issue ? 'Issues' : 'Open'}
            <ArrowUpRight />
          </Button>
        )}
      </div>
    </>
  )
}
