import { ArtifactList } from '../transcript/ArtifactList'
import { cycleArtifacts } from '../transcript/artifactSources'
import '@/components/ui/handoff-edge.css'
import { transcriptFor } from '../team/checkAttempts'
import {
  type CycleSelection,
  HandoffEdge,
  handoffKind,
  graphTarget,
  cycleSelection,
} from '@/components/ui/handoff-edge'
import { cycleReturn } from './cycleReturn'
import { assignmentOrigin, directionLabel } from './assignment'
import { useState, useRef, useLayoutEffect } from 'react'
import { ArrowUpRight, Check, CircleAlert, Clock3, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { goalPhase, questionStatus, type Goal, type Step } from '../../shared/loops'
import type { Task } from '../tasks/types'
import { Choice } from '../ui'
import { Portrait } from '../workspace/Crew'
import { currentWork } from '../tasks/activity'
import { sessionCode } from '../../shared/sessionCode'

type Props = { goal: Goal; tasks: Task[]; inspect: (t: Task) => void }
export function stepStatus(s: Step) {
  if (s.blockerId) return 'question'
  if (!s.outcome) return 'pending'
  if (s.outcome !== 'completed') return 'interrupted'
  if (s.gate?.state === 'met' && s.failed === 1) return 'baseline'
  if (
    s.verification?.state === 'incomplete' ||
    s.verification?.state === 'missing' ||
    s.verification?.state === 'failed' ||
    s.failed ||
    s.trial?.state === 'rejected' ||
    s.planning === 'retry' ||
    s.planning === 'blocked' ||
    s.criteria?.some((check) => check.state !== 'pass') ||
    (s.role === 'Reviewer' && s.summary?.trim().endsWith('VERDICT: REVISE'))
  )
    return 'revise'
  return 'complete'
}
// Consecutive test jobs execute in order. Only the last job in the stack
// hands off to the next column, even when all testers have the same profile.
function stageLayout<T extends Pick<Step, 'role'>>(turns: T[]) {
  let column = 0
  let row = 1
  return turns.map((step, index) => {
    const stacked = step.role === 'Tester' && turns[index - 1]?.role === 'Tester'
    if (stacked) row++
    else column++
    return { step, column, row, stacked }
  })
}

function cycleEntry(goal: Goal, first?: Step) {
  if (!first) return { phase: 'empty' } as const
  const position = goal.steps.indexOf(first)
  const prior = goal.steps[position - 1]
  const origin = assignmentOrigin(goal, position)
  if (!prior || first.cycle !== prior.cycle + 1) return { phase: 'start' } as const
  if (origin.kind !== 'agent') return { phase: 'operator' } as const
  const route = cycleReturn(prior, first.cycle, origin.kind)
  if (route) return { phase: 'return', prior, route } as const
  return { phase: 'continuation', prior } as const
}

const stages = { Lead: 'Plan', Builder: 'Build', Tester: 'Test', Reviewer: 'Review' }

export function CycleCrew({ goal, tasks, inspect }: Props) {
  const [selection, set] = useState<CycleSelection>({ phase: 'latest' })
  const latest = useRef(goal.cycle)
  useLayoutEffect(() => {
    latest.current = goal.cycle
    set((current) => cycleSelection(current, goal.cycle, { type: 'refresh' }))
  }, [goal.cycle])
  const view = cycleSelection(selection, goal.cycle, { type: 'refresh' })
  const cycle = view.phase === 'latest' ? goal.cycle : view.cycle
  function selectCycle(cycle: number) {
    const observed = latest.current
    set((current) =>
      cycleSelection(current, observed, { type: 'select', cycle, observed: goal.cycle }),
    )
  }
  const artifacts = cycleArtifacts(goal, cycle, tasks)
  const turns = goal.steps.filter((s) => s.cycle === cycle)
  const lastSlot = turns.at(-1)?.slot
  const upcoming =
    goalPhase(goal) === 'working' && cycle === goal.cycle && lastSlot !== undefined
      ? (goal.pipeline?.steps
          .slice(lastSlot + 1)
          .map((s, i) => ({ role: s.role, slot: lastSlot + i + 1, planned: s.label || s.name })) ??
        [])
      : []
  const nodes = stageLayout([...turns, ...upcoming])
  const entry = cycleEntry(goal, turns[0])
  const sender = entry.phase === 'return' ? transcriptFor(goal, entry.prior, tasks) : undefined
  const columns = Math.max(nodes.at(-1)?.column ?? 1, entry.phase === 'return' ? 3 : 1)
  const graph = useRef<HTMLDivElement>(null)
  const last = turns.at(-1)?.job
  useLayoutEffect(() => {
    const el = graph.current
    if (!el) return
    const reveal = () => {
      // Keep the node being read in view during a split resize or live append.
      const focus = document.activeElement
      const focused =
        focus instanceof HTMLButtonElement && el.contains(focus)
          ? focus
          : el.querySelector('[aria-current="step"]')
      if (focused) {
        const box = el.getBoundingClientRect()
        const node = focused.getBoundingClientRect()
        if (node.left < box.left) el.scrollLeft += node.left - box.left
        else if (node.right > box.right) el.scrollLeft += node.right - box.right
      } else {
        const active =
          el.querySelector<HTMLElement>('[aria-current="step"]') ??
          el.querySelector<HTMLElement>('.cycle-node:last-child')
        if (view.phase === 'history' || !active) el.scrollLeft = 0
        else
          el.scrollLeft +=
            active.getBoundingClientRect().right - el.getBoundingClientRect().right + 12
      }
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(el)
    return () => observer.disconnect()
  }, [last, cycle, view.phase])
  if (!goal.steps.length) return null
  return (
    <section aria-label="Cycle sessions" className="cycle-crew">
      <div className="cycle-toolbar">
        <strong>Stage graph</strong>
        <span>
          {turns.length} {turns.length === 1 ? 'session' : 'sessions'}
        </span>
        {view.phase === 'history' && (
          <Button
            size="xs"
            variant="ghost"
            className="cycle-latest"
            onClick={() => selectCycle(goal.cycle)}
          >
            Latest · C{goal.cycle}
          </Button>
        )}
        {goal.cycle > 1 && (
          <Choice
            label="Session cycle"
            options={Array.from({ length: goal.cycle }, (_, i) => 'Cycle ' + (i + 1))}
            value={'Cycle ' + cycle}
            onChange={(value) => selectCycle(Number(value.split(' ')[1]))}
          />
        )}
      </div>
      <div
        ref={graph}
        role="group"
        onKeyDown={(event) => {
          if (
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            !(event.target instanceof HTMLButtonElement)
          )
            return
          const nodes = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'),
          )
          const key =
            event.key === 'ArrowDown'
              ? 'ArrowRight'
              : event.key === 'ArrowUp'
                ? 'ArrowLeft'
                : event.key
          const target = graphTarget(nodes, event.target, key)
          if (!target) return
          event.preventDefault()
          target.focus()
        }}
        aria-label="Handoff graph"
        className="cycle-crew-list scroll-fade-x"
      >
        {!!turns.length && (
          <div
            className="cycle-stages"
            style={{ gridTemplateColumns: 'repeat(' + columns + ', minmax(164px, 1fr))' }}
          >
            {nodes.map(
              ({ step, column, stacked }) =>
                !stacked && (
                  <div
                    key={column}
                    style={{ gridColumn: column, gridRow: 1 }}
                    className="cycle-stage-label"
                  >
                    <span>{String(column).padStart(2, '0')}</span>
                    {goal.pipeline?.steps[step.slot ?? -1]?.stage || stages[step.role]}
                  </div>
                ),
            )}
            {entry.phase === 'return' && (
              <div className="cycle-return" data-kind={entry.route.kind}>
                <span className="cycle-bend" aria-hidden="true">
                  <svg viewBox="0 0 12 8" fill="none">
                    <path
                      d="M1 1L6 6L11 1"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <span className="cycle-route">
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={'View cycle ' + entry.prior.cycle + ' · ' + entry.route.label}
                    onClick={() => selectCycle(entry.prior.cycle)}
                  >
                    {entry.route.label} · C{entry.prior.cycle} → C{cycle}
                  </Button>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!sender}
                  onClick={() => sender && inspect(sender)}
                  className="cycle-sender"
                  title={
                    sessionCode(entry.prior.id) + ' · ' + (entry.prior.agent || entry.prior.role)
                  }
                >
                  <RotateCcw aria-hidden className="size-3 shrink-0" />
                  <span className="truncate">
                    {entry.prior.agent || entry.prior.role} · C{entry.prior.cycle}
                  </span>
                </Button>
              </div>
            )}
            {nodes.map(({ step, column, row, stacked }, index) => {
              const placement = {
                gridColumn: column,
                gridRow: row + (entry.phase === 'return' ? 2 : 1),
              }
              if ('planned' in step)
                return (
                  <div
                    className="cycle-node cycle-planned"
                    key={'plan-' + step.slot}
                    data-lower={row > 1 || undefined}
                    style={placement}
                  >
                    <HandoffEdge kind="handoff" vertical={stacked} />
                    <div>
                      <Portrait name={step.role} />
                      <span className="grid min-w-0">
                        <strong className="truncate font-medium">{step.planned}</strong>
                        <span className="text-xs">Planned</span>
                      </span>
                    </div>
                  </div>
                )
              const position = goal.steps.indexOf(step)
              const origin = assignmentOrigin(goal, position)
              const previous = goal.steps[position - 1]
              const task = transcriptFor(goal, step, tasks)
              const state = stepStatus(step)
              const live =
                state === 'pending' &&
                task?.following &&
                goalPhase(goal) === 'working' &&
                step === goal.steps.at(-1)
              const edge = handoffKind(origin.kind, previous?.cycle, step.cycle, !!live)
              const label = step.agent || step.role
              const source =
                origin.kind !== 'start' && origin.kind !== 'agent'
                  ? directionLabel[origin.kind]
                  : index === 0 && entry.phase === 'continuation'
                    ? origin.from + ' · C' + entry.prior.cycle
                    : undefined
              const specialization = goal.pipeline?.steps[step.slot ?? -1]?.label
              const display =
                specialization && label === step.role + ' · ' + specialization
                  ? specialization
                  : label
              const Status =
                state === 'complete' || questionStatus(goal, step) === 'Answered'
                  ? Check
                  : state === 'revise'
                    ? RotateCcw
                    : state === 'interrupted'
                      ? CircleAlert
                      : Clock3
              const detail =
                questionStatus(goal, step) ??
                (live
                  ? currentWork(task).label
                  : state === 'baseline'
                    ? 'Reproduced'
                    : state === 'revise'
                      ? 'Needs revision'
                      : state === 'interrupted'
                        ? step.outcome
                        : state === 'pending'
                          ? 'Pending'
                          : step.verification?.state === 'checked'
                            ? 'Verified'
                            : step.role === 'Lead'
                              ? 'Planned'
                              : 'Complete')
              return (
                <div
                  className="cycle-node"
                  data-lower={row > 1 || undefined}
                  key={step.job}
                  style={placement}
                >
                  {index > 0 && <HandoffEdge kind={edge} vertical={stacked} />}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!task}
                    aria-current={live ? 'step' : undefined}
                    aria-label={label}
                    aria-description={
                      detail +
                      ' · ' +
                      sessionCode(step.id) +
                      ' · From ' +
                      origin.from +
                      (task ? '' : ' · Transcript unavailable')
                    }
                    onClick={() => task && inspect(task)}
                    title={
                      origin.from +
                      ' → ' +
                      (step.agent || step.role) +
                      ' · ' +
                      sessionCode(step.id) +
                      ' · ' +
                      detail
                    }
                    data-phase={live ? 'running' : state}
                  >
                    <Portrait name={step.role} />
                    <span className="grid min-w-0 flex-1 gap-0.5 text-left">
                      {source && (
                        <span className="truncate text-[10px] leading-3 text-primary">
                          {source}
                        </span>
                      )}
                      <span className="truncate">{display}</span>
                      <span className="flex min-w-0 items-center gap-1 text-xs font-normal text-muted-foreground">
                        <Status aria-hidden className="size-3" />
                        <span className="truncate">{detail}</span>
                      </span>
                    </span>
                    <ArrowUpRight className="crew-link ml-auto size-3.5" />
                  </Button>
                </div>
              )
            })}
          </div>
        )}
        {!turns.length && (
          <span className="px-2 text-xs text-muted-foreground">
            {goal.proposal ? 'Waiting for Builder approval' : 'Preparing this cycle'}
          </span>
        )}
      </div>
      {!!artifacts.length && (
        <div className="border-t bg-card px-3 py-2">
          <ArtifactList compact key={cycle} items={artifacts} />
        </div>
      )}
    </section>
  )
}
