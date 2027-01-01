import type { Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
import type { Specialist } from '../../shared/production/staffing.ts'
import { sensitive } from '../../shared/production/toolkits.ts'
import { sensitive as sensitivePath } from '../untracked.ts'
import { shellCommand, suiteVerdict } from './evidence.ts'

export type Report = (kind: WorkUpdate['kind'], text: string, to?: string) => void

export const teamUpdates =
  'You’re working in a team chat. When you learn something a teammate would want to know, send a separate commentary message beginning TEAM: in your own words. Explain what happened with a concrete example, what you’ll try next, or how a teammate’s observation changed your approach. Keep it brief, like a note to a colleague. Lead with the outcome. Skip generic status updates, repeated findings and filler. Never invent a conversation. Keep private notes, code, paths, secrets and raw tool output out of chat. Keep the final report in its required format.'

// Compare whole labeled sections without rearranging the prose shown to readers.
function reportKey(text: string) {
  const [intro, ...sections] = (' ' + text).split(/(?=\b(?:version [12]|candidate):)/)
  return [intro, ...sections.map((s) => s.trim()).sort()].join(' ')
}

export function publicText(raw: string) {
  const text = raw.replace(/\s+/g, ' ').trim()
  if (
    !text ||
    sensitive.test(text) ||
    /(?:\/(?:tmp|var|private|opt|etc|root)\/|https?:\/\/|\x60{3}|[\p{C}]|[a-z0-9_-]{48,})/iu.test(
      text,
    )
  )
    return
  if (text.length <= 420) return text
  const boundary = text.slice(0, 420).match(/^.*[.!?](?=\s)/)?.[0]
  return boundary || text.slice(0, 417).replace(/\s+\S*$/, '') + '…'
}

// The detailed comparison is available in Proof. Keep a passing review
// short in chat and preserve decimals in examples such as $4.99.
export function reviewSummary(reason: string) {
  if (reason.length <= 180) return reason
  return reason.match(/^.*?[.!?](?=\s)/s)?.[0] ?? reason
}

export function reporter(
  ticket: Ticket,
  signal: AbortSignal,
  stage: WorkUpdate['stage'],
  member: Specialist | undefined,
  role: string,
): Report {
  return (kind, raw, to) => {
    if (signal.aborted || !['researching', 'building'].includes(ticket.phase)) return
    const text = publicText(raw)
    if (!text) return
    const agent = member?.id ?? role
    const rows = (ticket.worklog ??= [])
    const last = rows.at(-1)
    const delegation = kind === 'handoff' && role === 'Engineering manager'
    const key = delegation ? reportKey(text) : text
    const matches = (row: WorkUpdate) =>
      row.agent === agent &&
      row.stage === stage &&
      row.kind === kind &&
      (delegation ? reportKey(row.text) : row.text) === key &&
      row.to === to
    // A manager can repeat a delegation across retries and restored sessions.
    if (delegation ? rows.some(matches) : last && matches(last)) return
    rows.push({
      seq: (last?.seq ?? 0) + 1,
      at: Date.now(),
      stage,
      kind,
      agent,
      name: member?.name ?? role,
      role: member?.jobTitle ?? role,
      text,
      ...(to && { to }),
    })
    // Keep findings and handoffs when a long run generates lots of tool activity.
    if (rows.length > 160) {
      const tool = rows.findIndex((row, i) => i < rows.length - 1 && row.kind === 'action')
      rows.splice(tool < 0 ? 0 : tool, 1)
    }
  }
}

// Only publish intentional team messages and summaries of known operations.
// Never forward raw streams, reasoning, shell arguments, diffs or command output.
export function observeWork(
  report: Report,
  verify: string,
  stage: 'baseline' | 'verify' = 'verify',
) {
  const running = new Set<string>()
  return (line: string) => {
    const { type, item } = JSON.parse(line)
    if (!item || (type !== 'item.started' && type !== 'item.completed')) return
    const done = type === 'item.completed'
    if (item.type === 'agent_message' && done && typeof item.text === 'string') {
      const note = /^TEAM:\s*([^\r\n]+)$/i.exec(item.text.trim())
      if (note) report('finding', note[1])
    }
    if (item.type === 'file_change' && done && Array.isArray(item.changes) && item.changes.length) {
      const paths = item.changes
        .map((c: { path?: string } | null) => c?.path)
        .filter(
          (p: unknown) =>
            typeof p === 'string' &&
            /^[\w./-]{1,100}$/.test(p) &&
            !p.startsWith('/') &&
            !p.includes('..') &&
            !sensitivePath.test(p),
        )
      report(
        'action',
        item.status === 'failed'
          ? 'An edit failed'
          : paths.length
            ? 'Edited ' + paths.slice(0, 3).join(', ')
            : 'Edited the isolated copy',
      )
    }
    if (item.type !== 'command_execution' || typeof item.command !== 'string') return
    const command = shellCommand(item.command)
    const index =
      command === 'cd A && ' + verify ? 'A' : command === 'cd B && ' + verify ? 'B' : undefined
    if (command === verify || index) {
      const label = verify + (index ? ' · copy ' + index : '')
      if (!done) return report('action', 'Running ' + label)
      const verdict = suiteVerdict(
        typeof item.aggregated_output === 'string' ? item.aggregated_output : '',
        item.exit_code,
        item.status,
      )
      if (
        !verdict &&
        item.exit_code === 0 &&
        item.status === 'completed' &&
        typeof item.aggregated_output === 'string' &&
        /^(?:ℹ|#) tests 0\s*$/m.test(item.aggregated_output)
      )
        return stage === 'baseline'
          ? report('finding', 'No existing tests ran. We’ll need to add coverage for this work.')
          : report('failed', 'No tests ran. We still need a passing check.')
      if (!verdict) return report('failed', label + ' · No usable test summary')
      return report(verdict, label + (verdict === 'passed' ? ' · Tests passed' : ' · Tests failed'))
    }
    const file = /^(?:cat|head|tail)(?: -n \d+)? ([\w./-]{1,100})$/.exec(command)?.[1]
    const task =
      file && !file.startsWith('/') && !file.includes('..') && !sensitivePath.test(file)
        ? 'Reading ' + file
        : /^git (?:-C [AB] )?diff\b/.test(command)
          ? 'Inspecting the proposed changes'
          : /^(?:rg|grep|find)\b/.test(command)
            ? 'Searching the codebase'
            : /^(?:ls|git ls-files|git status)\b/.test(command)
              ? 'Checking the project files'
              : undefined
    if (!task) return
    if (!done) running.add(item.id)
    else if (running.delete(item.id)) return
    report('action', task)
  }
}
