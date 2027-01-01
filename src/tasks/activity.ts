import type { Entry, Task } from './types'

export const simulationInterval = (task: Task) => (task.source === 'Demo' ? 180 : 25)
export const clock = (s: number) => (s >= 60 ? Math.floor(s / 60) + 'm ' + (s % 60) + 's' : s + 's')
export function commandLabel(text: string) {
  return text
    .replace(/^Run\s+/, '')
    .replace(/^\S*\/(ba|z)?sh -\w+c (.*)$/s, '$2')
    .replace(/^'(.*)'$/s, '$1')
}

export function isTestCommand(text: string) {
  if (/^["']?cat\s*>/.test(commandLabel(text.slice(0, 2000)))) return false
  return /(?:^|[\s;&|/])(?:--test|test|jest|vitest|pytest|playwright\s+test)(?=$|[\s;&|:])/i.test(
    commandLabel(text.slice(0, 2000)),
  )
}

export function commandPhase(entry: Entry) {
  switch (entry.toolState) {
    case 'input-streaming':
    case 'input-available':
      return 'running'
    case 'output-denied':
    case 'output-error':
      return 'failed'
    case 'output-available':
      return 'finished'
    default:
      return 'unknown'
  }
}

function compact(line: string, limit: number) {
  return line.length <= limit ? line : line.slice(0, limit - 1) + '…'
}

// Parse a bounded window, never the entire log on each streamed delta. Keep
// the start for the first failing test and the end for the runner's summary.
function outputLines(detail: string) {
  let sample = detail
  if (detail.length > 16000) {
    const head = detail.slice(0, 4000)
    const tail = detail.slice(-12000)
    // Discard partial summary lines at the cuts, including clipped digits.
    sample = head.slice(0, head.lastIndexOf('\n') + 1) + tail.slice(tail.indexOf('\n') + 1)
  }
  return sample
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split(/[\r\n]+/)
    .map((line) => line.slice(0, 360).trim())
    .filter(Boolean)
}

function testCounts(lines: string[]) {
  let passed: number | undefined
  let failed: number | undefined
  for (const line of lines) {
    if (/^(?:ℹ|#)\s+tests\s+\d+$/.test(line)) {
      passed = undefined
      failed = undefined
    }
    const node = /^(?:ℹ|#)\s+(pass|fail)\s+(\d{1,7})$/.exec(line)
    if (node) {
      if (node[1] === 'pass') passed = Number(node[2])
      else failed = Number(node[2])
    } else if (/^(?:Tests?\s*:?\s+|=+\s*|\d+\s+(?:passed|failed)\b)/i.test(line)) {
      const pass = /\b(\d{1,7}) passed\b/.exec(line)
      const fail = /\b(\d{1,7}) failed\b/.exec(line)
      if (pass || fail) {
        passed = pass ? Number(pass[1]) : undefined
        failed = fail ? Number(fail[1]) : undefined
      }
    }
  }
  return { passed, failed }
}

export function commandFeedback(entry: Entry) {
  const phase = commandPhase(entry)
  const lines = outputLines(entry.detail || '')
  const fallback = lines
    .filter((line) => !/^(?:at\s|operator:|diff:|generatedMessage:|[{}]$)/.test(line))
    .at(-1)
  const note = fallback && compact(fallback, 150)
  if (!isTestCommand(entry.text)) return { phase, note }

  const { passed, failed } = testCounts(lines)
  const failure = lines.find(
    (line) => /^(?:✖|×|not ok \d+ -|FAILED)\s+/.test(line) && !line.includes('failing tests:'),
  )
  const name = failure
    ?.replace(/^(?:✖|×|not ok \d+ -|FAILED)\s+/, '')
    .replace(/\s+\([\d.]+ms\)$/, '')
  const actual = lines
    .find((line) => line.startsWith('actual: '))
    ?.slice(8)
    .replace(/,$/, '')
  const expected = lines
    .find((line) => line.startsWith('expected: '))
    ?.slice(10)
    .replace(/,$/, '')
  const assertion =
    lines.find((line) => /\s(?:!==|===|!=|==)\s/.test(line) && !line.startsWith('at ')) ||
    (actual && expected && 'Actual ' + actual + ', expected ' + expected) ||
    lines.find((line) => /^(?:AssertionError|E\s+assert |Error:|Expected:)/.test(line))
  if (phase === 'failed' || name || failed) {
    if (!name && !assertion && !failed && passed !== undefined)
      return { phase, note: 'Command failed after test output' }
    const counts = [
      phase !== 'running' && failed && passed !== undefined && passed + ' passed',
      failed && failed + ' failed',
    ].filter(Boolean)
    const details = [
      name && compact(name, 65),
      assertion && compact(assertion, 70),
      ...counts,
    ].filter(Boolean)
    return { phase, note: details.join(' · ') || note }
  }
  // A successful exit alone cannot establish any test count. Do not present
  // a partial summary as final while the runner may still emit more tests.
  if (phase === 'finished' && passed !== undefined)
    return { phase, note: passed + ' passed' + (failed === 0 ? ' · 0 failed' : '') }
  if (phase !== 'finished' && (passed !== undefined || lines.some((line) => line.startsWith('✔'))))
    return {
      phase,
      note: phase === 'running' ? 'Waiting for final test results' : 'Test outcome unavailable',
    }
  return { phase, note }
}

export function runPhase(task: Task) {
  if (task.stage === 'Queued') return 'queued'
  if (task.outcome === 'failed' || task.outcome === 'stopped' || task.outcome === 'interrupted')
    return task.outcome
  if (task.stage === 'Done') return 'completed'
  if (task.paused || task.outcome === 'paused') return 'paused'
  if (task.source === 'Transcript' && !task.following) return 'imported'
  if (task.stage === 'Review' && !task.following) return 'review'
  return 'live'
}

export function currentWork(task: Task) {
  const items = task.entries.slice(task.base || 0)
  const last = items.at(-1)
  const command = items.findLast((e) => e.kind === 'tool')
  const tool = command && commandLabel(command.text)
  const feedback = command && commandFeedback(command)
  const output = feedback?.note
  const pending = feedback?.phase === 'running'
  const age = task.lastEvent ? Math.max(0, Math.floor((Date.now() - task.lastEvent) / 1000)) : 0
  if (task.source === 'Transcript')
    return {
      label: task.following ? 'Watching ' + task.branch : 'Imported snapshot',
      note: last?.text,
    }
  if (task.source !== 'Codex') {
    const interval = simulationInterval(task)
    const next =
      task.stage === 'Testing' ? 'Review' : task.stage === 'Building' ? 'Testing' : 'Building'
    return {
      label:
        (task.source === 'Demo' ? 'Demo' : 'Simulation') +
        ' · ' +
        next +
        ' in ' +
        clock(interval - (task.seconds % interval)),
      note: last?.kind === 'assistant' ? last.text : output || last?.text,
    }
  }
  const elapsed = clock(
    Math.max(0, Math.floor((Date.now() - (task.startedAt || Date.now())) / 1000)),
  )
  if (
    !items.length &&
    task.following &&
    task.job &&
    task.startedJob !== task.job &&
    !task.plan?.length
  )
    return { phase: 'starting' as const, label: 'Starting session', elapsed, age }
  if (pending)
    return { label: tool || 'Running command', note: output || 'Waiting for output', elapsed, age }
  if (last?.streaming) return { label: 'Writing reply', typing: true, elapsed, age }
  const label =
    feedback?.phase === 'failed'
      ? 'Command failed'
      : tool
        ? 'Ran ' + tool
        : last?.kind === 'diff'
          ? 'Updated ' + last.text
          : 'Working'
  return { label, typing: label === 'Working', note: output, elapsed, age }
}
