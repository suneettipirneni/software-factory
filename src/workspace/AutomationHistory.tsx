import { useState } from 'react'
import {
  ArrowUpRight,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  History,
  Undo2,
  SkipForward,
  ListChecks,
  LoaderCircle,
  MousePointer2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Choice } from '../ui'
import type { Task } from '../tasks/types'
import type { Draft, Library } from './library'
import {
  automationHistory,
  runTime,
  type RunPhase,
  scheduleAction,
  type ScheduleAction,
} from './runHistory'
import './automationHistory.css'

const icons = {
  Queued: CircleDashed,
  Running: LoaderCircle,
  'Needs review': ListChecks,
  Attention: CircleAlert,
  Finished: CircleCheck,
  Skipped: SkipForward,
} satisfies Record<RunPhase, typeof History>
const date = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

export function AutomationHistory({
  tasks,
  library,
  show,
  start,
  scheduleChange,
}: {
  scheduleChange: (task: Task, action: ScheduleAction) => void
  tasks: Task[]
  library: Library
  show: (task: Task) => void
  start: (draft: Draft) => void
}) {
  const [filter, select] = useState('All runs')
  const [limit, expand] = useState(12)
  const history = automationHistory(tasks, library.repo)
  const rows = history.filter((row) => filter === 'All runs' || row.phase === filter)
  const schedules = new Map(library.list('Automations').map((r) => [r.id, r.name]))
  if (!history.length && !schedules.size && library.scheduleFeed !== 'retrying') return null

  return (
    <section className="automation-history" aria-label="Automation history">
      <header>
        <History />
        <h3>Run history</h3>
        <Badge variant="secondary">{rows.length}</Badge>
        <div className="ml-auto w-36">
          <Choice
            label="Filter automation runs"
            options={['All runs', ...Object.keys(icons)]}
            value={filter}
            onChange={(value) => {
              select(value)
              expand(12)
            }}
          />
        </div>
      </header>
      {library.scheduleFeed === 'retrying' && (
        <p role="alert">Schedule service unavailable. Retrying in 5 seconds.</p>
      )}
      {library.scheduleFeed === 'catching-up' && <p role="status">Loading scheduled runs…</p>}
      {!rows.length && (
        <p>
          {history.length
            ? 'No runs match this filter.'
            : 'Scheduled work will appear here for review before Codex starts.'}
        </p>
      )}
      {rows.slice(0, limit).map(({ task, phase, label }) => {
        const Icon = icons[phase]
        const run = task.automation!
        const name = schedules.get(run.id)
        const scheduled = run.trigger === 'schedule'
        const Trigger = scheduled ? CalendarClock : MousePointer2
        const queued = phase === 'Queued'
        const action = scheduleAction(task)
        return (
          <div className="automation-run" key={task.id} data-phase={phase}>
            <span className="run-state">
              <Icon />
              {label}
            </span>
            <div className="run-subject">
              <strong title={task.title}>{task.title}</strong>
              <small>
                {[task.profile, !name ? 'Schedule removed' : name !== task.title ? name : null]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
            <div className="run-timing">
              <span>
                <Trigger />
                {scheduled ? run.cadence : 'Manual'} ·{' '}
                {runTime(task) ? date.format(runTime(task)) : 'Unknown time'}
              </span>
              {scheduled && (run.skipped > 0 || run.queuedAt - run.due >= 60000) && (
                <small>
                  Due {date.format(run.due)}
                  {run.skipped > 0 && ' · ' + run.skipped + ' missed'}
                </small>
              )}
            </div>
            <div className="run-actions">
              {action && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  title={action === 'skip' ? 'Skip this run' : 'Restore to queue'}
                  aria-label={
                    (action === 'skip' ? 'Skip run for ' : 'Restore to queue for ') + task.title
                  }
                  onClick={() => scheduleChange(task, action)}
                >
                  {action === 'skip' ? <SkipForward /> : <Undo2 />}
                </Button>
              )}
              <Button
                size="xs"
                variant={queued ? 'outline' : 'ghost'}
                aria-label={(queued ? 'Review draft for ' : 'Open run for ') + task.title}
                onClick={() =>
                  queued
                    ? start({
                        queued: task.id,
                        repo: task.repo,
                        title: task.title,
                        playbook: task.playbook,
                        profileId: task.profileId,
                        profile: task.profile,
                        references: task.references,
                        referenceSource: task.id,
                        instructions: task.instructions ?? '',
                      })
                    : show(task)
                }
              >
                {queued ? 'Review draft' : 'Open'} <ArrowUpRight />
              </Button>
            </div>
          </div>
        )
      })}
      {rows.length > limit && (
        <Button variant="ghost" onClick={() => expand(limit + 24)}>
          Show more runs
        </Button>
      )}
    </section>
  )
}
