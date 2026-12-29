import type { RecordItem } from './contracts.ts'
import { assignedAgent } from './pipelines.ts'

export function visibleTo(item: RecordItem, repo: string) {
  return item.repo === repo || (item.repo === undefined && item.kind !== 'Automations')
}

type ScheduleState =
  | { state: 'paused' | 'waiting' }
  | { state: 'blocked'; reason: string }
  | { state: 'ready'; book: RecordItem; agent?: RecordItem }

// Resolve dependencies against the job's owner, independently of the currently
// displayed project. Re-evaluate blocked jobs after the operator repairs a link.
export function scheduleState(records: RecordItem[], job: RecordItem, now: number): ScheduleState {
  if (job.kind !== 'Automations' || !job.enabled) return { state: 'paused' }
  if (records.filter((item) => item.id === job.id).length > 1)
    return { state: 'blocked', reason: 'Resolve duplicate schedule IDs before queuing.' }
  if (!job.repo?.trim() || job.repo === 'All projects' || !job.next || !job.cadence)
    return { state: 'blocked', reason: 'Choose a project and start time.' }
  const candidates = records.filter((item) => item.id === job.body)
  const book = candidates[0]
  if (candidates.length !== 1 || book.kind !== 'Playbooks' || !visibleTo(book, job.repo))
    return { state: 'blocked', reason: 'Choose an available playbook in this project.' }
  const agents = records.filter((item) => item.kind === 'Agents')
  const agent = assignedAgent(
    agents.filter((item) => visibleTo(item, job.repo!)),
    book,
  )
  if (!agent && assignedAgent(agents, book))
    return { state: 'blocked', reason: 'Choose a playbook with an agent in this project.' }
  if (job.next > now) return { state: 'waiting' }
  return { state: 'ready', book, agent }
}
