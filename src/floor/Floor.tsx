import { PhasePicker, sequence } from './PhasePicker'
import { useEffect } from 'react'
import { ActivityBubbles } from './ActivityBubbles'
import {
  useRef,
  memo,
  lazy,
  Suspense,
  useState,
  useCallback,
  useMemo,
  Component,
  type ReactNode,
} from 'react'
import {
  RotateCcw,
  Maximize,
  Minimize,
  Minus,
  Plus,
  Tags,
  MessagesSquare,
  Pause,
  Play,
  Factory,
  ChefHat,
  Music,
  Briefcase,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Stage, Task } from '../tasks/types'
import { Marker, points } from './markers'
import type { Skin } from './world'
const Scene = memo(
  lazy(() => import('./Scene')),
  (a, b) =>
    a.action === b.action && a.props.labels === b.props.labels && sameScene(a.props, b.props),
)
export type Zone = Exclude<Stage, 'Done'> | 'Friction'
export type FloorProps = {
  tasks: Task[]
  selected?: Task
  choose: (zone: Zone) => void
  show: (task: Task) => void
  expanded: boolean
  expand: () => void
  covered: boolean
  motion: boolean
  toggleMotion: () => void
  skin: Skin
  changeSkin: (skin: Skin) => void
  friction: number
  portrait?: boolean
  labels?: boolean
  plane?: React.RefObject<HTMLDivElement | null>
  overlay?: React.RefObject<HTMLDivElement | null>
}
export type CameraAction =
  { kind: 'reset' | 'in' | 'out' } | { kind: 'phase'; zone: Zone; index: number }
class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
export function Floor(props: FloorProps) {
  const plane = useRef<HTMLDivElement>(null)
  const [bubbles, toggle] = useState(true)
  const { tasks, skin, expanded, expand, changeSkin, motion, toggleMotion } = props
  const overlay = useRef<HTMLDivElement>(null)
  // Switching A → B → A before B finishes still creates a new A scene.
  const generation = useMemo(() => ({ skin }), [skin])
  const [rendered, setRendered] = useState<typeof generation>()
  const ready = rendered === generation
  const [labels, setLabels] = useState(true)
  const [zoom, onZoom] = useState(100)
  const [action, act] = useState<CameraAction>({ kind: 'reset' })
  const [station, focus] = useState<Zone>()
  const [worker, pick] = useState<number>()
  const tracked = station ? tasks.find((t) => t.id === worker) : undefined
  const phase = tracked && tracked.stage !== 'Done' ? tracked.stage : station
  const rows = tasks.filter((t) => t.stage === phase)
  const chosen = rows.find((t) => t.id === worker) || rows[0]
  const index = Math.max(0, Math.min(2, rows.indexOf(chosen)))
  const back = () => {
    focus(undefined)
    act({ kind: 'reset' })
  }
  const select = (zone: Zone) => {
    focus(zone)
    pick(tasks.find((t) => t.stage === zone)?.id)
  }
  const step = (by: number) => {
    if (phase) select(sequence[(sequence.indexOf(phase) + by + sequence.length) % sequence.length])
  }
  useEffect(() => {
    if (phase) act({ kind: 'phase', zone: phase, index })
  }, [phase, index, chosen?.id])
  useEffect(() => {
    if (!phase) return
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        document.querySelector('[role="dialog"]') ||
        (e.target as HTMLElement)?.closest?.('input,textarea,[contenteditable],.inspector')
      )
        return
      if (e.key === 'Escape') {
        e.preventDefault()
        back()
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        step(e.key === 'ArrowRight' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [phase, tasks])
  function inspect(t: Task) {
    back()
    props.show(t)
  }
  const loaded = useCallback(() => setRendered(generation), [generation])
  const working = tasks.filter(
    (t) =>
      !t.paused &&
      !['Review', 'Queued'].includes(t.stage) &&
      (t.source !== 'Transcript' || t.following),
  )
  const live = tasks.some((t) => t.following)
  const samples = tasks.some((t) => t.source === 'Demo' || t.source === 'Local')
  return (
    <section
      className={'floor' + (ready ? ' ready' : '') + (expanded ? ' fullscreen' : '')}
      data-active={props.selected?.stage}
      data-phase={phase}
      aria-label="Factory environment"
    >
      {phase && (
        <PhasePicker
          openTask={(id) => {
            const t = tasks.find((t) => t.id === id)
            if (t) inspect(t)
          }}
          phase={phase}
          rows={rows}
          focus={chosen}
          step={step}
          pick={pick}
          back={back}
          open={() => (chosen ? inspect(chosen) : props.choose('Friction'))}
          skin={skin}
          friction={props.friction}
        />
      )}
      <div className="floor-heading">
        <h1>
          {skin === 'Factory' ? 'Factory floor' : skin}
          <span className="live" data-sample={!live && samples}>
            <i />
            {live ? 'Live' : samples ? 'Simulation' : 'Local'}
          </span>
        </h1>
        <p>
          <span>
            <i />
            {working.length} active
          </span>
          <span>
            <i />
            {tasks.filter((t) => t.stage === 'Review').length} in review
          </span>
          <span>
            <i />
            {tasks.filter((t) => t.stage === 'Queued').length} queued
          </span>
        </p>
      </div>
      <ToggleGroup
        className="skin"
        variant="outline"
        type="single"
        spacing={0}
        value={skin}
        onValueChange={(v) => v && changeSkin(v as Skin)}
      >
        {(
          [
            ['Factory', Factory],
            ['Kitchen', ChefHat],
            ['Studio', Music],
            ['Office', Briefcase],
          ] as const
        ).map(([name, Icon]) => (
          <ToggleGroupItem value={name} title={name} aria-label={name} key={name}>
            <Icon />
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Boundary
        fallback={
          <div className="no-gl">
            {points.map((p) => (
              <Marker key={p.stage} point={p} {...props} />
            ))}
            <p>WebGL unavailable</p>
          </div>
        }
      >
        <Suspense fallback={null}>
          <Scene
            props={{
              ...props,
              labels: labels && !phase,
              overlay,
              plane,
              selected: phase ? chosen : props.selected,
              portrait: !!phase,
              show: (t) => {
                if (t.stage !== 'Done') {
                  focus(t.stage)
                  pick(t.id)
                }
              },
            }}
            action={action}
            onZoom={onZoom}
            ready={loaded}
          />
        </Suspense>
        <div ref={overlay} className="floor-labels" hidden={!ready || !labels || !!phase}>
          {points.map((p) => (
            <Marker key={p.stage} point={p} {...props} choose={select} />
          ))}
        </div>
        {ready && bubbles && (!phase || (chosen && phase !== 'Queued')) && (
          <ActivityBubbles
            tasks={tasks}
            selected={phase ? chosen : props.selected}
            moving={motion}
            show={(task) => {
              inspect(task)
            }}
            plane={plane}
          />
        )}
      </Boundary>
      <div className="camera">
        <Button variant="ghost" size="icon" title="Recenter camera" onClick={back}>
          <RotateCcw />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Zoom out"
          onClick={() => act({ kind: 'out' })}
        >
          <Minus />
        </Button>
        <span>{zoom}%</span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Zoom in"
          onClick={() => act({ kind: 'in' })}
        >
          <Plus />
        </Button>
        <div className="camera-divider" aria-hidden />
        <Button
          variant="ghost"
          size="icon"
          title="Toggle labels"
          disabled={!!phase}
          aria-pressed={labels}
          onClick={() => setLabels(!labels)}
        >
          <Tags />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="Activity bubbles"
          aria-pressed={bubbles}
          onClick={() => toggle(!bubbles)}
        >
          <MessagesSquare />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title={motion ? 'Pause scene' : 'Animate scene'}
          onClick={toggleMotion}
        >
          {motion ? <Pause /> : <Play />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title={expanded ? 'Exit full screen' : 'Expand floor'}
          onClick={expand}
        >
          {expanded ? <Minimize /> : <Maximize />}
        </Button>
      </div>
    </section>
  )
}

// The canvas uses task identity and lifecycle only. Text deltas, evidence
// edits and elapsed time should never re-render the scene.
function sameScene(a: FloorProps, b: FloorProps) {
  return (
    a.portrait === b.portrait &&
    a.motion === b.motion &&
    a.covered === b.covered &&
    a.skin === b.skin &&
    a.expanded === b.expanded &&
    a.friction === b.friction &&
    a.selected?.id === b.selected?.id &&
    a.selected?.stage === b.selected?.stage &&
    a.tasks.length === b.tasks.length &&
    a.tasks.every((t, i) => {
      const next = b.tasks[i]
      return (
        t.id === next.id &&
        t.profile === next.profile &&
        t.stage === next.stage &&
        t.following === next.following &&
        t.paused === next.paused
      )
    })
  )
}
