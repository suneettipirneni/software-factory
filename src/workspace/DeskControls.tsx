import { sessionCode } from '../../shared/sessionCode.ts'
import { taskRole } from '../tasks/identity.ts'
import { ArrowDown, ArrowUp, LayoutDashboard, Radio } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Field, FieldLabel } from '@/components/ui/field'
import { useState } from 'react'
import { Dialog } from '../ui'
import { persist, stored } from './storage'
import type { Task } from '../tasks/types'
import { blockers } from '../../shared/deliveries'
import { Portrait } from './Crew'

import { widgets, type Layout } from '../../shared/contracts'
const defaults: Layout = { order: [...widgets], hidden: [], compact: true, crew: true }
export function useLayout() {
  const [layout, apply] = useState(() => stored('layout', defaults))
  function save(next: Layout) {
    apply(next)
    persist('layout', next)
  }
  return { layout, save }
}
export function DeskControls({ layout, save }: ReturnType<typeof useLayout>) {
  const [open, toggle] = useState(false)
  function move(index: number, direction: number) {
    const order = [...layout.order]
    const [item] = order.splice(index, 1)
    order.splice(index + direction, 0, item)
    save({ ...layout, order })
  }
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => toggle(true)}>
        <LayoutDashboard data-icon="inline-start" />
        Customize workspace
      </Button>
      {open && (
        <Dialog title="Customize workspace" close={() => toggle(false)}>
          <div className="flex flex-col gap-3 max-sm:[&_button:not([role=switch])]:min-h-10">
            <div className="divide-y">
              <h3 className="text-xs font-medium text-muted-foreground pb-2">Sidebar widgets</h3>
              {layout.order.map((item, i) => (
                <div key={item} className="flex gap-1 items-center py-1">
                  <Field orientation="horizontal">
                    <FieldLabel htmlFor={'widget-' + i}>{item}</FieldLabel>
                    <Switch
                      id={'widget-' + i}
                      disabled={item === 'Sessions'}
                      checked={!layout.hidden.includes(item)}
                      onCheckedChange={(v) =>
                        save({
                          ...layout,
                          hidden: v
                            ? layout.hidden.filter((n) => n !== item)
                            : [...layout.hidden, item],
                        })
                      }
                    />
                  </Field>
                  <Button
                    size="icon"
                    className="max-sm:w-10"
                    variant="ghost"
                    aria-label={'Move ' + item + ' up'}
                    disabled={!i}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    size="icon"
                    className="max-sm:w-10"
                    variant="ghost"
                    aria-label={'Move ' + item + ' down'}
                    disabled={i === layout.order.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown />
                  </Button>
                </div>
              ))}
            </div>
            <Field orientation="horizontal" className="max-sm:min-h-8">
              <Switch
                id="agents-visible"
                checked={layout.crew}
                onCheckedChange={(crew) => save({ ...layout, crew })}
              />
              <FieldLabel htmlFor="agents-visible">Show agent desk</FieldLabel>
            </Field>
            <Field orientation="horizontal" className="max-sm:min-h-8">
              <Switch
                id="compact"
                checked={layout.compact}
                onCheckedChange={(compact) => save({ ...layout, compact })}
              />
              <FieldLabel htmlFor="compact">Compact editor layout</FieldLabel>
            </Field>
            <div className="flex justify-between border-t pt-3">
              <Button variant="ghost" onClick={() => save(defaults)}>
                Restore defaults
              </Button>
              <Button onClick={() => toggle(false)}>Done</Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  )
}
export function Watchlist({
  tasks,
  show,
}: {
  tasks: Task[]
  show: (t: Task, tab?: string) => void
}) {
  const list = tasks.filter(
    (t) =>
      t.stage !== 'Done' &&
      (t.pinned || (t.stage === 'Queued' && blockers(t, tasks).length) || t.outcome === 'failed'),
  )
  if (!list.length) return null
  return (
    <section className="watchlist">
      <div className="panel-title">
        <Radio />
        Watchlist
      </div>
      {list.map((t) => {
        const ids = blockers(t, tasks)
        const source = tasks.find((p) => p.id === ids[0])
        return (
          <Button
            key={t.id}
            variant="ghost"
            onClick={() => show(source || t, source?.stage === 'Review' ? 'Review' : undefined)}
          >
            <Portrait name={taskRole(t)} />
            <span className="truncate">
              {t.title}
              <small>
                {source
                  ? 'Waiting for ' + sessionCode(source.id)
                  : t.outcome === 'failed'
                    ? 'Run failed'
                    : 'Pinned · ' + sessionCode(t.id)}
              </small>
            </span>
          </Button>
        )
      })}
    </section>
  )
}
export function RunnerStatus({ tasks, online }: { tasks: Task[]; online: boolean }) {
  const jobs = tasks.filter((t) => t.source === 'Codex' && t.following)
  const writer = jobs.some((t) => t.access === 'workspace-write')
  return (
    <div className="runner-strip">
      <Radio />
      <strong>{online ? 'CLI available' : 'Offline'}</strong>
      <span>
        {!online ? 'Local drafts only' : writer ? 'Exclusive writer' : jobs.length + ' / 4 readers'}
      </span>
      <div>
        {[0, 1, 2, 3].map((i) => (
          <i key={i} data-on={writer || jobs.length > i} />
        ))}
      </div>
    </div>
  )
}
