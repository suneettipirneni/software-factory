import { withHandoff } from '../../shared/handoff.ts'
import { hasOperatorBlock } from '../../shared/sessionPrompt.ts'
import type { TeamPost } from '../../shared/contracts.ts'
import { runSource, sameRun, type RunIdentity, type WorkflowRun } from '../../shared/github.ts'
import { matchesInvestigation } from '../../shared/ciInvestigation.ts'
import { githubTopic } from '../../shared/githubTopic.ts'
import type { Task } from '../tasks/types.ts'
import { adaptiveDirection } from '../team/discussionDecision.ts'
import { ciDiscussion } from '../team/ciDiscussion.ts'
import { failureLimit } from './githubFailures.ts'

export type CiWork = {
  task: Task
  kind: 'discussion' | 'investigation'
  jobs: number[]
  attempt: number
  head: string
  current: boolean
}

type Link = RunIdentity & Pick<CiWork, 'kind' | 'jobs'>

function discussion(project: string, task: Task, posts: TeamPost[]): Link | undefined {
  const handoff = task.handoff
  if (task.source !== 'Codex' || !handoff?.discussion) return
  const root = posts.find((p) => p.id === handoff.discussion)
  if (!root?.ci || root.body !== handoff.topic || root.channel !== handoff.channel) return

  // The editable handoff alone is not evidence of a discussion. Bind it to
  // the initial turnRequest prompt, before any replies or manual follow-ups.
  const first = task.entries[0]
  const { turn, limit, from, channel } = handoff
  if (
    !task.job ||
    first?.kind !== 'user' ||
    typeof task.instructions !== 'string' ||
    first.text.trim() !== task.instructions.trim() ||
    !Number.isSafeInteger(turn) ||
    turn < 1 ||
    (limit !== null && (!Number.isInteger(limit) || turn > limit || limit < 2 || limit > 10))
  )
    return
  const prompt = first.text.trim()
  const sender = 'Handoff from ' + from + ' to '
  const recipient = ' in #' + channel + '.'
  const heading = prompt.split('\n\n', 1)[0]
  if (!heading.startsWith(sender) || !heading.endsWith(recipient)) return
  const speaker = heading.slice(sender.length, -recipient.length)
  if (
    !speaker ||
    (task.profile && task.profile !== speaker) ||
    !prompt.startsWith(heading + '\n\nYou are ' + speaker + ' in a local engineering discussion ')
  )
    return

  const marker = '\n\nTopic from the operator: '
  const start = prompt.indexOf(marker)
  if (start < 0) return
  const topic = prompt.slice(start + marker.length)
  if (topic !== root.body && !topic.startsWith(root.body + '\n\n')) return
  const instruction = prompt.slice(0, start).split('\n\n').at(-1)
  if (limit === null) {
    const peer = instruction?.match(
      /@(.+?)(?: for the next invited perspective|, <specific question>)/,
    )?.[1]
    if (
      !peer ||
      (instruction !== adaptiveDirection(turn, peer, true) &&
        instruction !== adaptiveDirection(turn, peer, false))
    )
      return
  } else {
    const prefix = 'Turn ' + turn + ' of ' + limit + '. '
    if (!instruction?.startsWith(prefix)) return
    const direction = instruction.slice(prefix.length)
    if (
      turn === limit
        ? direction !==
          'Summarize the agreement or remaining disagreement and recommend the next step to the operator.'
        : !/^Address @.+ in your final answer and ask a specific question\.$/.test(direction)
    )
      return
  }
  const link = ciDiscussion(project, root.ci, posts)
  if (link.phase !== 'linked' || link.root !== root) return
  return { ...root.ci, kind: 'discussion', jobs: root.ci.jobs.map((j) => j.id) }
}

// A saved draft is editable. Match the exact instruction block in the
// original operator prompt, never a reference, playbook or later message.
function originalInstructions(task: Task, tasks: Task[]) {
  const first = task.entries[0]
  const text = task.instructions
  if (typeof text !== 'string' || !text || first?.kind !== 'user') return
  const prompt = first.text
  if (prompt === text || prompt === text.trim()) return text
  if (
    hasOperatorBlock(
      prompt,
      text,
      task.referenceReceipts,
      task.stage === 'Queued' ? '' : withHandoff('', task, tasks),
    )
  )
    return text
}

// Only standalone generated records count. Names are JSON strings and
// can themselves contain URLs, delimiters or text resembling another job.
const header = /^(\S+) · run ([1-9]\d*) · attempt ([1-9]\d*) · head ([a-f0-9]{40})$/
const jobLine = /^Job ([1-9]\d*) "(?:[^"\\]|\\["\\]|\\u[0-9a-f]{4})*" · "[a-zA-Z_]{1,40}"$/
const actionUrl = /https?:\/\/github\.com\/[^\s/]+\/[^\s/]+\/actions\/runs\//i

function investigation(task: Task, tasks: Task[]): Link | undefined {
  const instructions = originalInstructions(task, tasks)
  if (!instructions) return
  if (task.investigation) {
    const { topic, order } = task.investigation
    if (!matchesInvestigation(task.investigation, instructions)) return
    return { ...topic, kind: 'investigation', jobs: order }
  }
  // Historical sessions predate the structured investigation snapshot.
  const lines = instructions.split(/\r?\n/)
  const jobs: number[] = []
  let pin: RunIdentity | undefined
  let fence: string | undefined
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      if (!fence) fence = marker
      else if (marker.startsWith(fence)) fence = undefined
      continue
    }
    const match = header.exec(line)
    if (match) {
      if (fence || pin || !githubTopic.shape.repo.safeParse(match[1]).success) return
      pin = { repo: match[1], run: Number(match[2]), attempt: Number(match[3]), head: match[4] }
      if (
        !Number.isSafeInteger(pin.run) ||
        !Number.isSafeInteger(pin.attempt) ||
        lines[i + 1] !== '' ||
        lines[i + 2] !== runSource(pin) + '/attempts/' + pin.attempt
      )
        return
      i += 2
      continue
    }
    const job = jobLine.exec(line)
    if (job) {
      const id = Number(job[1])
      if (
        fence ||
        !pin ||
        !Number.isSafeInteger(id) ||
        jobs.includes(id) ||
        jobs.length >= failureLimit ||
        lines[i + 1] !== runSource(pin) + '/job/' + id
      )
        return
      jobs.push(id)
      i++
      continue
    }
    if (/^Job \d+ /.test(line) || actionUrl.test(line)) return
  }
  if (pin && jobs.length) return { ...pin, kind: 'investigation', jobs }
}

function duplicates<T>(values: T[]) {
  const seen = new Set<T>()
  const repeated = new Set<T>()
  for (const value of values) {
    if (seen.has(value)) repeated.add(value)
    seen.add(value)
  }
  return repeated
}

export function ciWork(
  project: string,
  run: WorkflowRun,
  tasks: Task[],
  posts: TeamPost[],
): CiWork[] {
  if (!project.trim()) return []
  const ids = duplicates(tasks.map((t) => t.id))
  const jobs = duplicates(tasks.flatMap((t) => (t.job ? [t.job] : [])))
  const queued = duplicates(tasks.flatMap((t) => (t.dispatchId ? [t.dispatchId] : [])))
  // Most sessions have no connection to this run. Avoid parsing every prompt
  // and checking every Team root on each streamed transcript update.
  const runMarker = ' · run ' + run.run + ' · attempt '
  const attemptPath = '/actions/runs/' + run.run + '/attempts/'
  const rows: CiWork[] = []
  for (const task of tasks) {
    if (
      task.repo !== project ||
      task.agent !== 'Codex' ||
      ids.has(task.id) ||
      !Number.isSafeInteger(task.id)
    )
      continue
    if (task.source === 'Codex') {
      if (!task.job?.trim() || jobs.has(task.job) || task.stage === 'Queued') continue
    } else if (
      task.source !== 'Local' ||
      task.stage !== 'Queued' ||
      task.job ||
      (task.dispatchId && queued.has(task.dispatchId))
    )
      continue
    if (
      task.handoff !== undefined
        ? !task.handoff?.topic?.includes(attemptPath)
        : !task.instructions?.includes(runMarker)
    )
      continue
    const link =
      task.handoff !== undefined ? discussion(project, task, posts) : investigation(task, tasks)
    if (!link || link.repo.toLowerCase() !== run.repo.toLowerCase() || link.run !== run.run)
      continue
    const { kind, attempt, head } = link
    rows.push({ task, kind, jobs: link.jobs, attempt, head, current: sameRun(link, run) })
  }
  const time = (task: Task) => task.createdAt ?? task.startedAt ?? 0
  return rows.sort(
    (a, b) =>
      Number(b.current) - Number(a.current) || time(b.task) - time(a.task) || b.task.id - a.task.id,
  )
}
