import { taskRole, taskName } from '../tasks/identity.ts'
import { ArrowUpRight, FlaskConical, CodeXml, ShieldCheck, Bot } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useState } from 'react'
import { Choice } from '../ui'
import type { Task } from '../tasks/types'
import { duration } from '../tasks/display'
import { Status } from '../tasks/Status'
import { newest } from '../tasks/metrics'
import { currentWork } from '../tasks/activity'

export function RoleIcon({ name }: { name: string }) {
  const Icon =
    name === 'Builder'
      ? CodeXml
      : name === 'Tester'
        ? FlaskConical
        : name === 'Reviewer'
          ? ShieldCheck
          : Bot
  return <Icon data-role={name} />
}

export function AgentWork({ tasks, show }: { tasks: Task[]; show: (t: Task) => void }) {
  const [choice, filter] = useState('All agents')
  const runs = tasks.filter((t) => t.source !== 'Transcript').sort(newest)
  const roles = Array.from(new Set(runs.map((t) => taskName(t))))
  const rows = runs.filter((t) => choice === 'All agents' || taskName(t) === choice)
  if (!runs.length) return null
  return (
    <section className="agent-work">
      <header>
        <h3>Session activity</h3>
        <Choice
          label="Filter activity by agent"
          value={choice}
          options={['All agents', ...roles]}
          onChange={filter}
        />
      </header>
      {rows.map((t) => (
        <Button key={t.id} variant="ghost" onClick={() => show(t)}>
          <RoleIcon name={taskRole(t)} />
          <span>
            <strong>{t.title}</strong>
            <small>
              {taskName(t)} · {t.source} · {t.following ? currentWork(t).label : t.repo}
            </small>
          </span>
          <Status task={t} />
          <time>{duration(t.seconds)}</time>
          <ArrowUpRight />
        </Button>
      ))}
    </section>
  )
}
