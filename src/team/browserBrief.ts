import type { BrowserDiagnostic } from '../../shared/browser.ts'
import type { RecordItem } from '../../shared/contracts.ts'
import { channelAsk } from './channelAsk.ts'

export type IssueChannel = 'engineering' | 'review'
export type BrowserHandoff = {
  project: string
  stage: (channel: IssueChannel, report: string) => void
}
type Selection = { phase: 'empty' } | { phase: 'selected'; rows: BrowserDiagnostic[] }
type Event = { type: 'clear' } | { type: 'toggle'; row: BrowserDiagnostic }
export const issueLimit = 8
export function issueSelection(state: Selection, event: Event): Selection {
  if (event.type === 'clear') return { phase: 'empty' }
  const rows = state.phase === 'selected' ? state.rows : []
  const row = event.row
  if (rows.some((r) => r.id === row.id)) {
    const remaining = rows.filter((r) => r.id !== row.id)
    return remaining.length ? { phase: 'selected', rows: remaining } : { phase: 'empty' }
  }
  if (rows.length >= issueLimit) return state
  return { phase: 'selected', rows: [...rows, row] }
}

// Only the bounded metadata emitted by the preview may enter a Team draft.
// A live row can repeat, change or fall off the end while the operator reads.
const summaries = {
  network:
    /^(GET|POST|HEAD|PATCH|DELETE|PUT|OPTIONS|Request) [a-z]+ · (HTTP [45]\d\d|Request failed)$/,
  console: /^Console (warning|error)$/,
  exception: /^Uncaught (Type|Reference|Syntax|Range|URI|Eval|Aggregate)?Error$/,
}
function line(row: BrowserDiagnostic) {
  if (
    !Number.isSafeInteger(row.at) ||
    row.at <= 0 ||
    row.at > 8640000000000000 ||
    !Number.isSafeInteger(row.count) ||
    row.count < 1 ||
    !Object.hasOwn(summaries, row.kind) ||
    !summaries[row.kind].test(row.summary) ||
    (row.location !== undefined && !/^Line \d{1,9}, column \d{1,9}$/.test(row.location))
  )
    return
  return [
    new Date(row.at).toISOString(),
    row.summary,
    row.location,
    row.count > 1 ? '×' + row.count : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
}
export function issueReport(selection: Selection, current: BrowserDiagnostic[]) {
  if (selection.phase === 'empty') return { phase: 'empty' as const }
  const lines: string[] = []
  for (const row of selection.rows) {
    const matches = current.filter((r) => r.id === row.id)
    const text = line(row)
    if (!text || matches.length !== 1 || line(matches[0]) !== text)
      return { phase: 'stale' as const }
    lines.push('- ' + text)
  }
  return {
    phase: 'ready' as const,
    report: ['Local browser observations · no browser access shared', ...lines].join('\n'),
  }
}

export function browserDraft(
  project: string,
  channel: IssueChannel,
  agents: RecordItem[],
  report: string,
  prior: string,
) {
  if (prior.includes(report)) return prior
  const question = 'How can we reproduce this, and what regression test would confirm the fix?'
  if (prior) return [prior, report].join('\n\n')
  const pair = ['test', 'review'].map((id) => agents.find((agent) => agent.id === id))
  if (pair.some((agent) => !agent || /[\r\n@]/.test(agent.name)))
    return [question, report].join('\n\n')
  const prompt = pair.map((agent) => '@' + agent?.name).join(' ') + ' ' + question
  const ask = channelAsk(project, channel, prompt, agents, true, false)
  const addressed =
    ask.phase === 'ready' &&
    ask.plan.speakers.length === 2 &&
    ask.plan.speakers.every((s, i) => s.agent.id === pair[i]?.id)
  return [addressed ? prompt : question, report].join('\n\n')
}
