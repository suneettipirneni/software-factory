import { cases } from '../codex/testCases.ts'
import type { Candidate, CandidateEvidence } from '../../shared/production/candidates.ts'
import { medianMs, type TimeBudget } from '../../shared/production/measurements.ts'
import { mutationCoverage, shellCommand, suiteVerdict } from './evidence.ts'
import { isolatedTurn } from './turn.ts'

export type Trial = {
  cwd: string
  binary: string
  audit?: boolean
  budget?: TimeBudget
  task: string
  verify: string
  signal: AbortSignal
  models: readonly string[]
}

export type TrialJournal = {
  evidence: CandidateEvidence[]
  // Keep full case identities in this run only. The persisted output is a bounded excerpt.
  requiredCases: [Set<string>, Set<string>]
}

type Check = { candidate: Candidate; command: string }

export async function trialTurn(
  options: Trial,
  directory: string,
  slot: number,
  round: number,
  prompt: string,
  checks: Check[],
  journal: TrialJournal,
) {
  const model = options.models[slot]
  const reviewer = slot >= 2
  const events = await isolatedTurn(
    options,
    directory,
    reviewer ? 'read-only' : 'workspace-write',
    model,
    prompt,
  )
  const evidence = new Map<Candidate, { record: CandidateEvidence; fullOutput: string }>()
  let message = ''
  for (const line of events) {
    const { type, item } = JSON.parse(line)
    if (type !== 'item.completed') continue
    if (item.type === 'agent_message') message = item.text
    if (item.type === 'file_change') {
      if (reviewer) throw Error('Reviewer modified a trial.')
      evidence.clear()
    }
    if (item.type !== 'command_execution' || typeof item.command !== 'string') continue
    const command = shellCommand(item.command)
    const check = checks.find((c) => c.command === command)
    if (!check) continue
    const { candidate } = check
    const { exit_code: exitCode, aggregated_output: output, status } = item
    evidence.delete(candidate)
    if (typeof output !== 'string' || !suiteVerdict(output, exitCode, status)) continue
    const record: CandidateEvidence = {
      candidate,
      model,
      round,
      role: reviewer ? 'reviewer' : 'builder',
      command,
      exitCode,
      output: output.slice(-6000),
    }
    const budget = options.budget
    if (budget && exitCode === 0) {
      const elapsedMs = medianMs(record.output, budget.name)
      if (elapsedMs !== undefined) {
        record.elapsedMs = elapsedMs
        if (elapsedMs > budget.maxMs)
          record.regression = `${budget.name} median ${elapsedMs} ms exceeded the ${budget.maxMs} ms budget.`
      }
    }
    evidence.set(candidate, { record, fullOutput: output })
  }
  for (const { record } of evidence.values()) journal.evidence.push(record)
  const blocked = typeof message === 'string' && /^BLOCKED:\s*(.{5,500})$/s.exec(message.trim())
  if (blocked) throw Error('Blocked: ' + blocked[1])
  if (typeof message === 'string' && /^BLOCKED\b/i.test(message.trim()))
    throw Error('Invalid blocker report.')
  if (evidence.size !== checks.length)
    throw Error(
      'Missing executable trial evidence. Run the requested suite exactly and include a runner summary.',
    )
  if (typeof message !== 'string' || !message.trim()) throw Error('Missing trial report.')
  for (const { record, fullOutput } of evidence.values()) {
    const required = journal.requiredCases[record.candidate]
    if (record.exitCode !== 0) {
      const failed = cases(fullOutput, true)
      if (failed.size) record.failedCases = [...failed]
      for (const name of failed) required.add(name)
      continue
    }
    if (options.budget && record.elapsedMs === undefined)
      throw Error(
        `Missing comparable measurements for ${options.budget.name}. Include at least three FACTORY_MS samples in the final 6,000 characters of every passing suite.`,
      )
    if (options.audit && !mutationCoverage(record.output))
      throw Error('The audit needs five different passing mutation cases in each test summary.')
    if (required.size) {
      const passed = cases(fullOutput, false)
      for (const name of required)
        if (!passed.has(name)) throw Error('Missing named rerun for a previously failing test.')
      record.replayed = [...required]
    }
  }
  return message
}
