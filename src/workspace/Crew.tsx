import {agentRole,belongsTo} from '../tasks/identity'
import { Plus, Radio, ArrowUpRight } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Menu } from '../ui'
import type { Task } from '../tasks/types'
import type { Draft, RecordItem } from './library'
import { outcome } from '../tasks/display'
import { currentWork } from '../tasks/activity'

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
export function Crew({
  agents,
  tasks,
  show,
  start,
}: {
  agents: RecordItem[]
  tasks: Task[]
  show: (t: Task) => void
  start: (d: Draft) => void
}) {
  return (
    <div className="crew-bar">
      <div className="crew-line">
        <Radio />
        Agent desk
        <span>{tasks.filter((t) => t.following && t.source === 'Codex').length} live</span>
      </div>
      <div className="crew-grid">
        {agents.map((a) => {
          const work = tasks.filter(
            (t) => belongsTo(t,a),
          )
          const current =
            work.find((t) => t.following) ||
            work.find((t) => !['Review', 'Queued'].includes(t.stage)) ||
            work[0]
          return (
            <div key={a.id} data-model={portrait(agentRole(a))} data-running={!!current?.following}>
              <Menu
                label={'Assign or inspect ' + a.name}
                trigger={
                  <>
                    <Portrait name={agentRole(a)} />
                    <span>
                      <strong>{a.name}</strong>
                      <small>
                        {current?.following
                          ? currentWork(current).label
                          : work.length
                            ? work.length + ' ' + (work.length === 1 ? 'session' : 'sessions')
                            : 'Available'}
                      </small>
                    </span>
                    <ArrowUpRight />
                  </>
                }
              >
                <DropdownMenuItem onSelect={() => start({ profile: a.name })}>
                  <Plus />
                  Assign to {a.name}
                </DropdownMenuItem>
                {!!work.length && <DropdownMenuSeparator />}
                {work.map((t) => (
                  <DropdownMenuItem key={t.id} onSelect={() => show(t)}>
                    <span className="max-w-52 truncate">{t.title}</span>
                    <small className="ml-auto text-muted-foreground">{outcome(t)}</small>
                  </DropdownMenuItem>
                ))}
              </Menu>
            </div>
          )
        })}
      </div>
    </div>
  )
}
