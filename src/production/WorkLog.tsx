import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Reactions, WorkContext } from '../team/Reactions'
import { workConversation } from '../team/workMessages'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  RotateCw,
  Terminal,
} from 'lucide-react'
import type { Ticket, WorkUpdate } from '../../shared/production/contracts'
import { teamMembers } from '../../shared/production/staffing'
import { Portrait } from '../workspace/Crew'
import { Button } from '@/components/ui/button'

const icons = {
  action: Terminal,
  passed: Check,
  failed: CircleAlert,
  blocked: CircleAlert,
  retry: RotateCw,
}

function keyFinding(row: WorkUpdate) {
  return row.kind === 'finding' || row.kind === 'blocked'
}

function Line({ row }: { row: WorkUpdate }) {
  const Icon = row.kind in icons ? icons[row.kind as keyof typeof icons] : undefined
  const tone =
    row.kind === 'passed'
      ? 'text-emerald-400'
      : row.kind === 'action' || row.kind === 'started'
        ? 'text-muted-foreground'
        : 'text-amber-300'
  return (
    <div
      className={
        'flex min-w-0 items-start gap-1.5 wrap-anywhere ' +
        (Icon
          ? 'text-xs leading-5 ' + (row.kind === 'retry' ? 'text-muted-foreground' : tone)
          : 'text-sm leading-5')
      }
    >
      {Icon && <Icon className="mt-1 size-3 shrink-0" aria-hidden />}
      <span>{row.text}</span>
    </div>
  )
}

export function WorkLog({
  ticket,
  disconnected,
  refresh,
}: {
  ticket: Ticket
  disconnected: boolean
  refresh?: () => void
}) {
  const { rows, originals, reactions, targets } = workConversation(ticket.worklog ?? [])
  const activeGoal = ticket.phase === 'researching' || ticket.phase === 'building'
  const live = activeGoal && !disconnected && !refresh
  const [expanded, expand] = useState<boolean>()
  const [filter, select] = useState('')
  const [paused, pause] = useState(false)
  const [showActivity, setActivity] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const id = useId()
  const stopped = ticket.phase === 'failed' || ticket.phase === 'cancelled'
  const open =
    expanded ?? (activeGoal || ticket.phase === 'paused' || (stopped && rows.some(keyFinding)))
  const speakers = new Map(rows.map((row) => [row.agent, row.name]))
  const selected = speakers.has(filter) ? filter : ''
  const working = new Set(ticket.turn?.agents)
  const latestByAgent = new Map(
    rows.filter((row) => row.kind !== 'social').map((row) => [row.agent, row]),
  )
  // Keep the complete activity trail and individual filters. The summary
  // needs a finding just once when a reviewer repeats it on a retry.
  const recent = new Map<string, string>()
  const summary = showActivity
    ? rows
    : rows.filter((row) => {
        if (row.kind !== 'finding') return true
        const key = row.stage + '/' + row.agent
        if (recent.get(key) === row.text && !targets.has(row)) return false
        recent.set(key, row.text)
        return true
      })
  const visible = summary.filter(
    (row) =>
      (!selected || row.agent === selected) &&
      (showActivity ||
        keyFinding(row) ||
        originals.has(row) ||
        targets.has(row) ||
        (!stopped && (row.kind === 'handoff' || row.kind === 'retry')) ||
        (live && working.has(row.agent) && latestByAgent.get(row.agent) === row)),
  )
  const lastByAgent = new Map(visible.map((row) => [row.agent, row.seq]))
  const latest = visible.at(-1)?.seq
  useLayoutEffect(() => {
    const box = viewport.current
    const entries = content.current
    if (!box || !entries || !open || paused) return
    const follow = () => {
      box.scrollTop = box.scrollHeight
    }
    follow()
    const observer = new ResizeObserver(follow)
    observer.observe(box)
    observer.observe(entries)
    return () => observer.disconnect()
  }, [open, latest, paused, selected, showActivity])
  if (!rows.length) return null
  const people = ticket.crew ? teamMembers(ticket.crew) : []
  return (
    <section aria-label="Team updates" className="min-w-0 text-foreground">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Button
          variant="ghost"
          size="xs"
          type="button"
          className="min-h-7 gap-1.5"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => expand(!open)}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {live && (
            <span
              aria-hidden
              className="size-1.5 rounded-full bg-emerald-400 motion-safe:animate-pulse"
            />
          )}
          {live
            ? 'Live updates'
            : !activeGoal
              ? 'Team updates'
              : refresh
                ? 'Updates paused'
                : 'Reconnecting…'}
          {!open && <span className="text-muted-foreground">{rows.length}</span>}
        </Button>
        {activeGoal && refresh && (
          <Button size="xs" variant="ghost" onClick={refresh}>
            Refresh updates
          </Button>
        )}
        {open && (
          <div className="flex max-w-full flex-wrap items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              className="min-h-7 text-muted-foreground aria-pressed:text-foreground"
              aria-pressed={showActivity}
              onClick={() => {
                setActivity(!showActivity)
                expand(true)
                pause(false)
              }}
            >
              Show activity
            </Button>
            {speakers.size > 1 && (
              <NativeSelect
                size="sm"
                className="min-w-0 max-w-36"
                aria-label="Follow teammate"
                value={selected}
                onChange={(e) => {
                  select(e.target.value)
                  expand(true)
                  pause(false)
                }}
              >
                <NativeSelectOption value="">Everyone</NativeSelectOption>
                {[...speakers].map(([agent, name]) => (
                  <NativeSelectOption key={agent} value={agent}>
                    {name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </div>
        )}
      </div>
      <div hidden={!open} id={id} className="relative">
        <div
          ref={viewport}
          role="region"
          aria-label="Goal activity"
          aria-live={live && !paused ? 'polite' : 'off'}
          tabIndex={0}
          className="max-h-[min(34dvh,19rem)] min-w-0 overflow-y-auto overscroll-contain rounded-md border bg-muted/15"
          onScroll={(e) => {
            const box = e.currentTarget
            const away = box.scrollHeight - box.scrollTop - box.clientHeight > 12
            if (away) expand(true)
            pause(away)
          }}
        >
          <div ref={content} className="grid grid-cols-1 gap-1 px-2.5 pt-1 pb-2.5">
            {!visible.length && (
              <div className="py-2 text-xs text-muted-foreground">
                {stopped
                  ? 'Show activity to see the checks and handoffs.'
                  : 'No updates to show yet.'}
              </div>
            )}
            {visible.map((row, i) => {
              const prior = visible[i - 1]
              const newStage = prior?.stage !== row.stage
              const heading =
                newStage ||
                originals.has(row) ||
                originals.has(prior) ||
                (row.kind === 'finding' &&
                  (prior.kind === 'action' ||
                    prior.kind === 'passed' ||
                    prior.kind === 'failed')) ||
                prior.agent !== row.agent ||
                row.to ||
                prior.to ||
                row.at - prior.at > 60000
              const person = people.find((p) => p.id === row.agent)
              const active =
                live && working.has(row.agent) && lastByAgent.get(row.agent) === row.seq
              return (
                <div key={row.seq} className="min-w-0">
                  {newStage && (
                    <div className="my-1 flex items-center gap-2 text-[11px] font-medium text-muted-foreground">
                      {row.stage}
                      <span className="h-px flex-1 bg-border" />
                    </div>
                  )}
                  <div
                    role="group"
                    aria-label={row.name}
                    className={'relative min-w-0 pl-7 ' + (heading ? 'pt-1.5' : '')}
                  >
                    {heading && (
                      <div className="flex flex-wrap items-center gap-x-1.5 text-xs">
                        <span className="absolute top-1 left-0 size-6 [&_img]:size-full!">
                          <Portrait name={person?.role ?? row.role} />
                        </span>
                        <span className="font-semibold wrap-anywhere">{row.name}</span>
                        {row.to && !originals.has(row) && (
                          <>
                            <ArrowRight
                              aria-label="to"
                              size={12}
                              className="text-muted-foreground"
                            />
                            <span className="wrap-anywhere">{row.to}</span>
                          </>
                        )}
                        {row.role !== row.name && (
                          <span className="text-[11px] text-muted-foreground wrap-anywhere">
                            {row.role}
                          </span>
                        )}
                        <time
                          className="text-[11px] text-muted-foreground"
                          dateTime={new Date(row.at).toISOString()}
                        >
                          {new Date(row.at).toLocaleTimeString([], {
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                        </time>
                      </div>
                    )}
                    {row.kind === 'reply' && prior !== originals.get(row) && (
                      <WorkContext original={originals.get(row)} />
                    )}
                    <Line row={row} />
                    <Reactions items={reactions.get(row)} />
                    {active && selected && (
                      <div className="text-[11px] text-emerald-400">Working now</div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        {paused && (
          <Button
            size="xs"
            variant="secondary"
            className="absolute right-3 bottom-2 shadow"
            onClick={() => pause(false)}
          >
            <ArrowDown />
            Latest
          </Button>
        )}
      </div>
    </section>
  )
}
