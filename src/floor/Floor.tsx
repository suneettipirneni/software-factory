import { Crew, PersonActions, type CrewProps } from '../workspace/Crew'
import { useBoard } from '../board/useBoard'
import {
  departments,
  departmentNames,
  departmentColors,
  floorPeople,
  resolveFocus,
  workstation,
  type FloorPerson,
  type FloorFocus,
  type Department,
} from './departments'
import { ArrowLeft, ChevronLeft, ChevronRight, X } from 'lucide-react'
import './departments.css'
import { useProjectWork } from '../production/ProjectWork'
import { PhasePicker } from './PhasePicker'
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
  Moon,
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
import type { Task } from '../tasks/types'
import { collaboration } from './officeLife'
import { Marker, points } from './markers'
import type { Skin } from './world'
import { initialView, transition, resolveView, type Zone } from './floorView'
import { Workload } from './Workload'
const Scene = memo(
  lazy(() => import('./Scene')),
  (a, b) =>
    a.action === b.action && a.props.labels === b.props.labels && sameScene(a.props, b.props),
)
export type { Zone } from './floorView'
export type FloorProps = {
  crew: boolean
  message: CrewProps['message']
  start: CrewProps['start']
  people?: FloorPerson[]
  person?: string
  focus?: CrewProps['focus']
  zoomDepartment?: CrewProps['zoom']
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
  | { kind: 'reset' | 'in' | 'out' }
  | { kind: 'phase'; zone: Zone; index: number; person?: string; at?: [number, number, number] }
  | { kind: 'department'; zone: Department; person?: string; at?: [number, number, number] }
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
  const [attempt, retry] = useState(0)
  const generation = useMemo(() => ({ skin, attempt }), [skin, attempt])
  const [rendered, setRendered] = useState<typeof generation>()
  const ready = rendered === generation
  const [labels, setLabels] = useState(true)
  const [zoom, onZoom] = useState(100)
  const [action, act] = useState<CameraAction>({ kind: 'reset' })
  const floor = useRef<HTMLElement>(null)
  const planning = useBoard()
  const { stations, openTicket, desk } = useProjectWork()
  const people = floorPeople(
    planning.agents,
    tasks,
    desk.data?.tickets ?? [],
    planning.board?.issues ?? [],
  )
  const [focus, look] = useState<FloorFocus>({ kind: 'home' })
  const { person, zone, team, page, pages, visible } = resolveFocus(focus, people)
  const [view, setView] = useState(initialView)
  const quiet = view.mode === 'quiet'
  const { phase, rows, chosen, index } = resolveView(view, tasks)
  function send(event: Parameters<typeof transition>[1]) {
    setView((previous) => transition(previous, event, tasks))
  }
  const back = (restore = true) => {
    if (restore && phase)
      requestAnimationFrame(() =>
        floor.current
          ?.querySelector<HTMLButtonElement>('.workload-trigger')
          ?.focus({ preventScroll: true }),
      )
    look({ kind: 'home' })
    send({ type: 'home' })
    act({ kind: 'reset' })
  }
  function select(zone: Zone, worker?: number) {
    look({ kind: 'home' })
    send({ type: 'select', zone, worker })
  }
  function room(value?: Department, slide = 0) {
    if (!value) return back()
    send({ type: 'home' })
    look({ kind: 'zone', zone: value, page: slide })
    if (skin !== 'Factory') changeSkin('Factory')
    act({ kind: 'department', zone: value })
  }
  function inspectPerson(id: string) {
    const next = people.find((p) => p.agent.id === id)
    if (!next) return
    send({ type: 'home' })
    look({ kind: 'person', id })
    if (skin !== 'Factory') changeSkin('Factory')
    act({ kind: 'department', zone: next.zone, person: id, at: workstation(next) })
  }
  const dismissPerson = () => room(zone, page)
  const crew: CrewProps = {
    people,
    zone,
    selected: person?.agent.id,
    focus: inspectPerson,
    zoom: room,
    show: inspect,
    message: props.message,
    start: props.start,
    goal: openTicket,
    issue: planning.open,
  }
  const personClose = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (focus.kind === 'person' && !person) back(false)
    else if (person) personClose.current?.focus({ preventScroll: true })
  }, [focus, person?.agent.id])
  useEffect(() => {
    if (!zone) return
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        props.covered ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.shiftKey ||
        document.querySelector('[role=dialog],[role=menu],[role=listbox]') ||
        (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable],.inspector')
      )
        return
      if (e.key === 'Escape') {
        e.preventDefault()
        if (person) dismissPerson()
        else back()
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        const by = e.key === 'ArrowRight' ? 1 : -1
        if (person && team.length)
          inspectPerson(team[(person.index + by + team.length) % team.length].agent.id)
        else if (zone)
          room(
            departments[(departments.indexOf(zone) + by + departments.length) % departments.length],
          )
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [zone, person?.agent.id, page, props.covered, people])

  const step = (by: number) => send({ type: 'step', by })
  const inPhase = !!phase
  useEffect(() => {
    if (inPhase)
      floor.current
        ?.querySelector<HTMLButtonElement>('.phase-head button')
        ?.focus({ preventScroll: true })
  }, [inPhase])
  useEffect(() => {
    if (phase) {
      const worker = skin === 'Factory' && chosen && people.find((p) => p.tasks.includes(chosen))
      act({
        kind: 'phase',
        zone: phase,
        index,
        person: worker ? worker.agent.id : undefined,
        at: worker ? workstation(worker) : undefined,
      })
    }
  }, [phase, index, chosen?.id])
  useEffect(() => {
    if (!phase) return
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        document.querySelector('[role="dialog"],[role="menu"],[role="listbox"]') ||
        (e.target as HTMLElement)?.closest?.(
          'input,textarea,select,[contenteditable],.inspector,[role=tablist]',
        )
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
    back(false)
    props.show(t)
  }
  const loaded = useCallback(() => setRendered(generation), [generation])
  const live = tasks.some((t) => t.following) || stations.some((s) => s.stage !== 'Review')
  const samples = tasks.some((t) => t.source === 'Demo' || t.source === 'Local')
  return (
    <>
      <section
        data-skin={skin}
        data-department={zone}
        ref={floor}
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
            pick={(id) => select(phase, id)}
            quiet={quiet}
            back={back}
            open={() => (chosen ? inspect(chosen) : props.choose('Friction'))}
            skin={skin}
            friction={props.friction}
          />
        )}
        {zone && (
          <div className="floor-department">
            <Button variant="outline" size="sm" onClick={() => back()}>
              <ArrowLeft />
              Floor
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => room(zone, page)}
              style={{ color: departmentColors[zone] }}
            >
              {departmentNames[zone]} · {team.length}
            </Button>
            {pages > 1 && !person && (
              <>
                <Button
                  aria-label="Previous seats"
                  size="icon-sm"
                  variant="ghost"
                  disabled={page === 0}
                  onClick={() => room(zone, page - 1)}
                >
                  <ChevronLeft />
                </Button>
                <span>
                  {page + 1}/{pages}
                </span>
                <Button
                  aria-label="Next seats"
                  size="icon-sm"
                  variant="ghost"
                  disabled={page + 1 === pages}
                  onClick={() => room(zone, page + 1)}
                >
                  <ChevronRight />
                </Button>
              </>
            )}
            {!person && (
              <Button variant="ghost" size="sm" onClick={() => select(zone)}>
                View work
              </Button>
            )}
          </div>
        )}
        {person && (
          <aside className="floor-profile" aria-label={person.agent.name + ' details'}>
            <Button
              size="icon-sm"
              className="person-close"
              variant="ghost"
              aria-label="Close teammate details"
              ref={personClose}
              onClick={dismissPerson}
            >
              <X />
            </Button>
            <PersonActions {...crew} person={person} />
          </aside>
        )}
        <div className="floor-heading">
          <h1>
            {skin === 'Factory' ? 'Factory floor' : skin}
            <span className="live" data-sample={!live && samples}>
              <i />
              {live ? 'Live' : samples ? 'Simulation' : 'Local'}
            </span>
          </h1>
          <Workload tasks={tasks} friction={props.friction} select={select} />
        </div>
        <ToggleGroup
          className="skin"
          variant="outline"
          type="single"
          spacing={0}
          value={skin}
          onValueChange={(v) => {
            if (v) {
              back(false)
              changeSkin(v as Skin)
            }
          }}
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
          key={attempt}
          fallback={
            <div className="no-gl">
              {points.map((p) => (
                <Marker key={p.stage} point={p} {...props} choose={select} />
              ))}
              <p>WebGL unavailable</p>
              <Button size="sm" variant="outline" onClick={() => retry((n) => n + 1)}>
                Retry 3D view
              </Button>
            </div>
          }
        >
          {!ready && (
            <div role="status" className="floor-loading">
              Preparing {skin}…
            </div>
          )}
          <Suspense fallback={null}>
            <Scene
              props={{
                ...props,
                people: visible,
                person: person?.agent.id,
                focus: inspectPerson,
                motion: motion && !quiet,
                labels: labels && !phase && !quiet,
                overlay,
                plane,
                selected: phase ? chosen : props.selected,
                portrait: !!phase,
                show: (t) => {
                  if (t.stage !== 'Done') {
                    select(t.stage, t.id)
                  }
                },
              }}
              action={action}
              onZoom={onZoom}
              ready={loaded}
            />
          </Suspense>
          <div
            ref={overlay}
            className="floor-labels"
            hidden={!ready || !labels || !!phase || quiet}
          >
            {zone
              ? visible
                  .filter((p) => p.zone === zone && (!person || person.agent.id === p.agent.id))
                  .map((p) => {
                    const [x, , z] = workstation(p)
                    return (
                      <button
                        key={p.agent.id}
                        className="seat-label"
                        title={p.agent.jobTitle || p.agent.name}
                        aria-label={'Inspect ' + p.agent.name}
                        data-agent={p.agent.id}
                        data-selected={!!person}
                        data-position={[x, person ? 1.58 : 1.475, z].join(',')}
                        data-status={p.status}
                        onClick={() => inspectPerson(p.agent.id)}
                      >
                        {p.agent.name}
                      </button>
                    )
                  })
              : points.map((p) => (
                  <Marker
                    key={p.stage}
                    point={p}
                    {...props}
                    people={people}
                    zoomDepartment={room}
                    choose={select}
                  />
                ))}
          </div>
          {ready && !zone && !quiet && bubbles && (!phase || (chosen && phase !== 'Queued')) && (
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
          <Button variant="ghost" size="icon" title="Recenter camera" onClick={() => back()}>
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
            title="Quiet mode"
            aria-label="Quiet mode"
            aria-pressed={quiet}
            onClick={() => send({ type: 'toggleQuiet' })}
          >
            <Moon />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title="Toggle labels"
            disabled={!!phase || quiet}
            aria-pressed={labels && !quiet && !phase}
            onClick={() => setLabels(!labels)}
          >
            <Tags />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title="Activity bubbles"
            disabled={quiet}
            aria-pressed={bubbles && !quiet}
            onClick={() => toggle(!bubbles)}
          >
            <MessagesSquare />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title={motion ? 'Pause scene' : 'Animate scene'}
            disabled={quiet}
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
      {props.crew && !props.selected && !props.expanded && <Crew {...crew} />}
    </>
  )
}

// The canvas uses task identity and lifecycle only. Text deltas, evidence
// edits and elapsed time should never re-render the scene.
function sameScene(a: FloorProps, b: FloorProps) {
  return (
    a.person === b.person &&
    a.people?.length === b.people?.length &&
    !!a.people?.every((person, i) => {
      const other = b.people?.[i]
      return (
        !!other &&
        person.agent.id === other.agent.id &&
        person.zone === other.zone &&
        person.index === other.index &&
        person.status === other.status &&
        collaboration(person) === collaboration(other) &&
        person.tasks.length === other.tasks.length &&
        person.tasks.every((t, n) => t.id === other.tasks[n].id)
      )
    }) &&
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
