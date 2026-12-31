import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import {
  ChevronUp,
  ChevronDown,
  CircleCheck,
  CircleDot,
  ClipboardCheck,
  Crosshair,
  Kanban,
  MessageCircle,
  Plus,
  Search,
  Target,
  Terminal,
  UsersRound,
  Zap,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import {
  departmentColors,
  departments,
  departmentNames,
  type Department,
  type FloorPerson,
} from '../floor/departments'
import { agentRole } from '../tasks/identity'
import { outcome } from '../tasks/display'
import type { Task } from '../tasks/types'
import type { Draft } from './library'
import './crew.css'

export function portrait(name: string) {
  if (name === 'Builder' || name === 'Reviewer' || name === 'Tester') return name.toLowerCase()
  return 'lead'
}
export function Portrait({ name }: { name: string }) {
  return (
    <img
      className="agent-face"
      src={'/' + portrait(name) + '.webp'}
      width={44}
      height={44}
      alt=""
      draggable={false}
    />
  )
}

export type CrewProps = {
  people: FloorPerson[]
  zone?: Department
  selected?: string
  zoom: (zone?: Department) => void
  focus: (id: string) => void
  message: (id: string) => void
  show: (task: Task) => void
  start: (draft: Draft) => void
  goal: (id: string) => void
  issue: (id: string) => void
}
const availability = {
  available: { icon: CircleCheck, label: 'Available' },
  assigned: { icon: CircleDot, label: 'Assigned' },
  live: { icon: Zap, label: 'Live' },
  review: { icon: ClipboardCheck, label: 'In review' },
}
function Status({ status }: { status: FloorPerson['status'] }) {
  const { icon: Icon, label } = availability[status]
  return (
    <span className="crew-status" data-status={status} title={label}>
      <Icon size={13} />
      <span>{label}</span>
    </span>
  )
}

export function PersonActions({
  person,
  message,
  start,
  goal,
  issue,
  show,
}: CrewProps & { person: FloorPerson }) {
  const { agent, tasks, tickets, issues, status } = person
  const role = agentRole(agent)
  return (
    <div className="crew-details" data-model={portrait(role)}>
      <div className="crew-bio">
        <Portrait name={role} />
        <div>
          <div className="crew-identity">
            <strong>{agent.name}</strong>
            <Status status={status} />
          </div>
          <p>{agent.jobTitle || role}</p>
        </div>
      </div>
      {!!agent.expertise?.length && <p>{agent.expertise.join(' · ')}</p>}
      <div className="crew-contact">
        <Button size="sm" onClick={() => message(agent.id)} aria-label={'Message ' + agent.name}>
          <MessageCircle />
          Message
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => start({ profile: agent.name, profileId: agent.id })}
        >
          <Plus />
          <span>Assign to {agent.name}</span>
        </Button>
      </div>
      {!!(tasks.length + tickets.length + issues.length) && (
        <section className="crew-work" aria-label={'Work for ' + agent.name}>
          {tickets.map((t) => (
            <button key={t.id} onClick={() => goal(t.id)} title={t.title}>
              <Target size={14} />
              <span>
                <small>Goal · {t.phase}</small>
                {t.title}
              </span>
            </button>
          ))}
          {issues.map((i) => (
            <button key={i.id} onClick={() => issue(i.id)} title={i.title}>
              <Kanban size={14} />
              <span>
                <small>
                  {i.id} · {i.blocked || i.deliveryBlock ? 'Blocked' : i.column}
                </small>
                {i.title}
              </span>
            </button>
          ))}
          {tasks.map((t) => (
            <button key={t.id} onClick={() => show(t)} title={t.title}>
              <Terminal size={14} />
              <span>
                <small>Session · {outcome(t)}</small>
                {t.title}
              </span>
            </button>
          ))}
        </section>
      )}
    </div>
  )
}

type Position = 'fits' | 'first' | 'middle' | 'last'
function RosterPaging({
  roster,
  count,
}: {
  roster: RefObject<HTMLDivElement | null>
  count: number
}) {
  const [position, setPosition] = useState<Position>('fits')
  useEffect(() => {
    const list = roster.current
    if (!list) return
    function measure() {
      if (!list) return
      const overflow = list.scrollHeight - list.clientHeight
      setPosition(
        overflow <= 1
          ? 'fits'
          : list.scrollTop < 1
            ? 'first'
            : list.scrollTop >= overflow - 1
              ? 'last'
              : 'middle',
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    list.addEventListener('scroll', measure)
    measure()
    return () => {
      observer.disconnect()
      list.removeEventListener('scroll', measure)
    }
  }, [roster, count])
  function page(by: number) {
    const list = roster.current
    if (list) list.scrollTop += by * list.clientHeight
  }
  return position === 'fits' ? null : (
    <div className="crew-paging">
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Previous people"
        disabled={position === 'first'}
        onClick={() => page(-1)}
      >
        <ChevronUp />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Next people"
        disabled={position === 'last'}
        onClick={() => page(1)}
      >
        <ChevronDown />
      </Button>
    </div>
  )
}

export function Crew({ people, zone, selected, zoom, focus }: CrewProps) {
  const [query, search] = useState('')
  const roster = useRef<HTMLDivElement>(null)
  const filter = query.trim().toLowerCase()
  const members = people.filter((p) => !zone || p.zone === zone)
  const visible = members.filter(
    ({ agent, status }) =>
      !filter ||
      [
        agent.name,
        agent.jobTitle,
        agentRole(agent),
        availability[status].label,
        ...(agent.expertise ?? []),
      ]
        .join(' ')
        .toLowerCase()
        .includes(filter),
  )
  const choices = [undefined, ...departments].map((id) => ({
    id,
    label: id ? departmentNames[id] : 'All',
    count: id ? people.filter((p) => p.zone === id).length : people.length,
  }))
  // The scene can select someone outside the current search. Keep the navigator
  // aligned without scrolling the surrounding floor or taking keyboard focus.
  useLayoutEffect(() => {
    search('')
  }, [selected, zone])
  useLayoutEffect(() => {
    const list = roster.current
    if (!list) return
    const active = list.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!active || filter) {
      list.scrollTop = 0
      return
    }
    const offset = active.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (offset < 0 || offset + active.offsetHeight > list.clientHeight) list.scrollTop += offset
  }, [selected, zone, filter, visible.length])
  return (
    <section className="crew-bar crew-navigator" aria-label="Agent desk">
      <div className="crew-switch">
        <div role="group" aria-label="Departments" className="crew-departments">
          {choices.map(({ id, label, count }) => (
            <button
              key={label}
              style={id ? ({ '--crew-tone': departmentColors[id] } as CSSProperties) : undefined}
              aria-pressed={zone === id}
              onClick={() => zoom(id)}
            >
              {!id && <UsersRound size={14} />}
              {label}
              <span>{count}</span>
            </button>
          ))}
        </div>
        <NativeSelect
          size="sm"
          className="crew-select"
          aria-label="Department"
          value={zone ?? ''}
          onChange={(e) => zoom(departments.find((id) => id === e.target.value))}
        >
          {choices.map(({ id, label, count }) => (
            <option value={id ?? ''} key={label}>
              {id ? label : 'All people'} · {count}
            </option>
          ))}
        </NativeSelect>
        <label className="crew-search">
          <Search size={14} />
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            aria-label="Find people by name or expertise"
            placeholder="Search"
          />
        </label>
        <RosterPaging roster={roster} count={visible.length} />
      </div>
      <div className="crew-roster" ref={roster} data-large={people.length > 8}>
        {visible.map(({ agent, status, zone: team }) => {
          const role = agentRole(agent)
          return (
            <button
              key={agent.id}
              style={{ '--crew-tone': departmentColors[team] } as CSSProperties}
              data-model={portrait(role)}
              title={'Assign or inspect ' + agent.name}
              aria-pressed={agent.id === selected}
              onClick={() => focus(agent.id)}
            >
              <Portrait name={role} />
              <span className="crew-name">
                <strong>{agent.name}</strong>
                <small>{agent.jobTitle || role}</small>
              </span>
              <Status status={status} />
              {agent.id === selected && <Crosshair size={13} className="crew-target" />}
            </button>
          )
        })}
        {!visible.length && (
          <p role="status">
            {filter
              ? 'No matching people'
              : zone
                ? 'Nobody in this department'
                : 'No people on this project'}
          </p>
        )}
      </div>
    </section>
  )
}
