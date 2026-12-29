import type { Entry, Task } from '../tasks/types'

type RetryState = { status: 'failed' } | { status: 'retrying' | 'passed'; entry: Entry }

export type FailureSession = {
  task: Task
  failures: Entry[]
  retry: RetryState
}

export type FailurePattern = {
  key: string
  command: string
  sessions: FailureSession[]
  failures: number
  recovered: number
}

// Only remove Factory's display prefix. Shell wrappers, quoting, whitespace
// inside arguments and case can all change what a command actually does.
function recordedCommand(entry: Entry) {
  if (entry.kind !== 'tool' || !/^Run[ \t]/.test(entry.text)) return
  // The transcript parser clips at this boundary. Two prefixes may be identical.
  if (entry.text.length >= 64000) return
  const command = entry.text.replace(/^Run[ \t]+/, '')
  if (command.trim()) return command
}

export function recurringFailures(tasks: Task[]): FailurePattern[] {
  const groups = new Map<string, FailurePattern>()
  const seen = new Set<number>()
  for (const task of tasks) {
    if (seen.has(task.id)) continue
    seen.add(task.id)
    const session = new Map<string, FailureSession>()
    // Replay immutable transcript snapshots in call order. An older command
    // finishing late cannot supersede the result of a more recent retry.
    for (const entry of task.entries) {
      const command = recordedCommand(entry)
      if (!command) continue
      const prior = session.get(command)
      switch (entry.toolState) {
        case 'output-error':
          if (prior) {
            prior.failures.push(entry)
            prior.retry = { status: 'failed' }
          } else {
            session.set(command, { task, failures: [entry], retry: { status: 'failed' } })
          }
          break
        case 'output-available':
          if (prior) prior.retry = { status: 'passed', entry }
          break
        case 'input-available':
        case 'input-streaming':
          if (prior) prior.retry = { status: 'retrying', entry }
          break
      }
    }
    for (const [command, hit] of session) {
      const key = JSON.stringify([task.repo, task.source, command])
      const group = groups.get(key) ?? { key, command, sessions: [], failures: 0, recovered: 0 }
      group.sessions.push(hit)
      group.failures += hit.failures.length
      if (hit.retry.status === 'passed') group.recovered++
      groups.set(key, group)
    }
  }
  return [...groups.values()]
    .filter((group) => group.sessions.length >= 2)
    .sort((a, b) => b.sessions.length - a.sessions.length || b.failures - a.failures)
}

// Use only fixed categories and numeric aggregates in the exported draft.
// Even a command's executable or a session title can contain private data.
function category(command: string) {
  const script = command.replace(/^\/(?:usr\/)?bin\/(?:ba|z)?sh -l?c ['"]/, '')
  if (
    /^(?:(?:pnpm|npm|yarn|bun) (?:run )?test|pytest|cargo test|go test)(?:\s|['"]?$)/.test(script)
  )
    return 'Test'
  if (/^(?:(?:pnpm|npm|yarn|bun) (?:run )?build|cargo build|go build)(?:\s|['"]?$)/.test(script))
    return 'Build'
  if (/^(?:(?:pnpm|npm|yarn|bun) (?:run )?lint|eslint)(?:\s|['"]?$)/.test(script)) return 'Lint'
  return 'Command'
}

export function draftRunbook({ command, sessions, failures, recovered }: FailurePattern) {
  return [
    '# ' + category(command) + ' failure runbook',
    '',
    `${failures} failures across ${sessions.length} sessions. The latest attempt passed in ${recovered}.`,
    '',
    '## Reproduce',
    '1. Check out the affected revision in a clean worktree. Record tool versions.',
    '2. Run [reviewed command with safe arguments] from [working directory].',
    '3. Compare [expected result] with [observed symptom and exit code].',
    '',
    '## Investigate',
    recovered
      ? 'Compare the last failure with a passing retry. Check changes in dependencies, inputs and environment before treating this as intermittent.'
      : 'Compare the first failing step across sessions. Isolate one input or dependency at a time.',
    'Record [confirmed cause] and [smallest fix].',
    '',
    '## Verify',
    '- [ ] Run the original check twice in a fresh worktree.',
    '- [ ] Add a regression case and confirm it fails before the fix and passes after.',
    '- [ ] Run the wider suite and record a sanitized result.',
    '',
  ].join('\n')
}
