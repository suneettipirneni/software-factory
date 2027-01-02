import { useInheritedModel } from '../workspace/inheritedModel'
import { sessionCode } from '../../shared/sessionCode.ts'
import { identity, assignedAgent } from '../tasks/identity'
import { withHandoff } from './handoff'
import { DependencyLinks, DependencyPicker } from './Dependencies'
import { blockers, validateDeliveries } from '../../shared/deliveries'
import { LockKeyhole, CirclePlay, Layers, ArrowUpRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog } from '../ui'
import { buildPrompt, type Library } from './library'
import { promptProblem, referenceSelection } from './referenceAudit'
import type { useTasks } from '../tasks/useTasks'
import type { Task } from '../tasks/types'
import type { Connection } from '../tasks/codex'
export function Batch({
  store,
  connection,
  show,
  library,
  repo,
}: {
  store: ReturnType<typeof useTasks>
  repo: string
  connection?: Connection
  show: (t: Task) => void
  library: Library
}) {
  const inheritedModel = useInheritedModel()
  const queued = store.tasks.filter(
    (t) => t.stage === 'Queued' && t.source === 'Local' && t.repo === repo,
  )
  const [ids, setIds] = useState<number[]>([])
  const [confirm, set] = useState(false)
  const [busy, working] = useState(false)
  const waiting = new Set(queued.filter((t) => blockers(t, store.tasks).length).map((t) => t.id))
  const agents = library.list('Agents')
  const knowledge = library.list('Knowledge')
  const problems = new Map<number, string>()
  for (const task of queued) {
    const audit = referenceSelection(knowledge, repo, task.references ?? [], task)
    const problem =
      audit.phase === 'blocked'
        ? audit.message
        : audit.phase === 'review'
          ? 'Knowledge changed or was not versioned. Review the references.'
          : promptProblem(prepare(task).prompt)
    if (problem) problems.set(task.id, problem)
  }
  const available = queued.filter(
    (t) => !waiting.has(t.id) && !problems.has(t.id) && assignedAgent(agents, t),
  )
  const rows = available.filter((t) => ids.includes(t.id))
  function link(task: Task, requires: number[]) {
    try {
      validateDeliveries(store.tasks.map((t) => (t.id === task.id ? { ...t, requires } : t)))
    } catch (error) {
      toast.error((error as Error).message)
      return
    }
    setIds(ids.filter((id) => id !== task.id))
    store.update(task.id, { requires })
  }
  const slots = store.tasks.some((t) => t.following && t.access === 'workspace-write')
    ? 0
    : 4 - store.tasks.filter((t) => t.following && t.source === 'Codex').length
  function prepare(t: Task) {
    const agent = assignedAgent(agents, t)
    if (t.replaces && agent) {
      const prompt = buildPrompt(
        t.title,
        t.instructions ?? t.title,
        agent,
        library.list('Playbooks').find((b) => b.id === t.playbook),
      )
      return { agent, prompt: withHandoff(prompt, t, store.tasks) }
    }
    const prompt = t.references
      ? t.entries[0].text
      : agent
        ? buildPrompt(t.title, t.entries[0].text, agent)
        : ''
    return { agent, prompt: withHandoff(prompt, t, store.tasks) }
  }
  async function launch() {
    if (!connection || busy || !rows.length || rows.length > slots) return
    working(true)
    const results = await Promise.allSettled(
      rows.map(async (t) => {
        const { agent, prompt } = prepare(t)
        if (!agent) throw Error('Reassign the missing agent first.')
        const task = await store.create(
          {
            queueId: t.id,
            title: t.title,
            repo: t.repo,
            ...identity(agent),
            model: agent.model,
            effort: agent.effort || 'medium',
            access: 'read-only',
            delegation: t.delegation,
            investigation: t.investigation,
            instructions: t.instructions ?? t.entries[0].text,
            references: t.references,
            referenceReceipts: t.referenceReceipts,
            playbook: t.playbook,
            prompt,
          },
          true,
        )
        return task
      }),
    )
    working(false)
    set(false)
    const failures = results.filter((r) => r.status === 'rejected')
    if (failures.length)
      toast.error(failures.length + ' still queued. ' + failures[0].reason.message)
    const first = results.find((r) => r.status === 'fulfilled')
    if (first?.status === 'fulfilled') show(first.value)
  }
  return (
    <div className="launch-queue">
      <header>
        <h3>
          <Layers />
          Launch queue
        </h3>
        <Badge variant="secondary">{available.length} ready</Badge>
        <Badge variant="outline">{queued.length - available.length} blocked</Badge>
      </header>
      {!queued.length && (
        <div className="queue-empty">
          <CirclePlay />
          <h3>Nothing queued</h3>
          <p>Select a report and create tasks, or save a draft from New session.</p>
        </div>
      )}
      {queued
        .slice()
        .reverse()
        .map((t) => {
          const assigned = assignedAgent(agents, t)
          const problem = problems.get(t.id)
          const blocked = waiting.has(t.id) || !assigned || !!problem
          const options = t.report
            ? store.tasks.filter((row) => row.report === t.report && row.repo === t.repo)
            : []
          return (
            <section key={t.id} className="queue-item" data-blocked={blocked}>
              <Checkbox
                aria-label={'Select ' + t.title}
                disabled={blocked || busy}
                checked={!blocked && ids.includes(t.id)}
                onCheckedChange={(on) =>
                  setIds(on ? [...ids, t.id] : ids.filter((id) => id !== t.id))
                }
              />
              <div className="min-w-0 flex-1">
                <Button variant="ghost" onClick={() => show(t)}>
                  <span className="truncate">{t.title}</span>
                  <ArrowUpRight />
                </Button>
                <p>
                  {sessionCode(t.id)} · {assigned?.name || t.profile} · {t.repo}
                  {t.investigation && (
                    <span className="block">
                      CI · {t.investigation.topic.repo} · Run #{t.investigation.topic.run} · Attempt{' '}
                      {t.investigation.topic.attempt}
                    </span>
                  )}
                  {problem && (
                    <span className="block text-amber-300">
                      {problem} Open this session to review and launch.
                    </span>
                  )}
                  {!assigned && (
                    <span className="block text-amber-300">
                      Open this session to reassign its agent.
                    </span>
                  )}
                </p>
                <DependencyLinks
                  task={t}
                  tasks={store.tasks}
                  open={(id) => show(store.tasks.find((row) => row.id === id)!)}
                />
              </div>
              <div className="queue-state">
                <span>
                  {blocked ? <LockKeyhole /> : <CirclePlay />}
                  {!assigned ? 'No agent' : blocked ? 'Blocked' : 'Ready'}
                </span>
                {!busy && (
                  <DependencyPicker row={t} options={options} change={(ids) => link(t, ids)} />
                )}
              </div>
            </section>
          )
        })}
      {!!queued.length && (
        <footer>
          <small>
            {connection ? slots + ' read-only slots available' : 'Local runner unavailable'}
          </small>
          {available.length > 1 && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || (!rows.length && slots < 1)}
              onClick={() => setIds(rows.length ? [] : available.slice(-slots).map((t) => t.id))}
            >
              {rows.length
                ? 'Clear selection'
                : 'Select ready · ' + Math.min(available.length, slots)}
            </Button>
          )}
          <Button
            disabled={!rows.length || !connection || rows.length > slots || busy}
            onClick={() => set(true)}
          >
            Run selected · {rows.length}
          </Button>
        </footer>
      )}
      {confirm && (
        <Dialog title="Start parallel Codex sessions" close={() => !busy && set(false)}>
          <p>Read-only access to {connection?.cwd}. Each task uses your local Codex account.</p>
          {rows.some((t) => t.investigation) && (
            <p role="status">
              {busy
                ? 'Checking GitHub and starting verified sessions…'
                : 'Factory will recheck selected failures on GitHub. Changed or unavailable investigations stay queued.'}
            </p>
          )}
          {rows.map((t) => {
            const { agent, prompt } = prepare(t)
            return (
              <section key={t.id}>
                <strong>{t.title}</strong>
                <p>
                  {agent?.name} · {agent?.model || inheritedModel} · {agent?.effort || 'medium'}{' '}
                  effort
                </p>
                {t.references && !t.replaces && agent?.name !== t.profile && (
                  <p>
                    This saved prompt still uses the original name {t.profile}. To refresh it, open
                    the session and choose Review and launch.
                  </p>
                )}
                <pre>{prompt}</pre>
              </section>
            )
          })}
          <Button disabled={busy || !rows.length || rows.length > slots} onClick={launch}>
            Start {rows.length} read-only sessions
          </Button>
        </Dialog>
      )}
    </div>
  )
}
