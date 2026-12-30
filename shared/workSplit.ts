import { parseIntent } from './intent.ts'
import type { Duty, Goal } from './loops.ts'
import { automaticReview } from './pipelines.ts'

// Owners are slot labels from the frozen automatic pipeline. Model text
// cannot choose a profile, change the order or grant workspace access.
const stages = automaticReview.steps.slice(1)
const labels = stages.map((s) => s.label ?? s.role)
export const dutyLimit = 300
export function splitInstructions(count: number) {
  return [
    'For ## Work split use exactly five dash bullets in this order. Replace each … with a different concrete task (up to 300 characters). Link the fix to your observation. Name inputs and expected outcomes for the independent checks.',
    ...stages.map((s, i) => '- ' + labels[i] + (s.role === 'Tester' ? ' [all]' : '') + ': …'),
    'Tester brackets select original acceptance criteria 1–' +
      count +
      '. Keep [all] or use comma-separated numbers in brackets. Across the three Testers cover every criterion. Builder and Reviewer always cover all. Each stage receives the prior handoff.',
  ].join('\n')
}

function normalized(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\s]+/gu, ' ')
    .trim()
}

type Split = { phase: 'assigned'; duties: Duty[] } | { phase: 'invalid'; reason: string }
export function workSplit(tasks: string[], count: number): Split {
  const duties: Duty[] = []
  const covered = new Set<number>()
  if (tasks.length !== stages.length)
    return { phase: 'invalid', reason: 'Give each of the five stages exactly one work bullet.' }
  for (const [index, task] of tasks.entries()) {
    const row = task.match(/^([a-z]+)(?: \[(all|[1-9]\d?(?:, *[1-9]\d?)*)\])?: +(.+)$/i)
    const tester = stages[index].role === 'Tester'
    const label = labels[index]
    if (!row || row[1].toLowerCase() !== label.toLowerCase() || !!row[2] !== tester)
      return {
        phase: 'invalid',
        reason:
          'Start bullet ' + (index + 1) + ' with “' + label + (tester ? ' [all]' : '') + ': ”.',
      }
    const text = row[3].trim()
    if (
      text.length < 6 ||
      text.length > dutyLimit ||
      /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/.test(text) ||
      !/[\p{L}\p{N}]/u.test(text) ||
      duties.some((d) => normalized(d.text) === normalized(text))
    )
      return { phase: 'invalid', reason: 'Give ' + label + ' a distinct task of 6–300 characters.' }
    const checks =
      !row[2] || row[2].toLowerCase() === 'all'
        ? Array.from({ length: count }, (_, i) => i + 1)
        : row[2].split(',').map(Number)
    if (checks.some((n) => n > count) || new Set(checks).size !== checks.length)
      return {
        phase: 'invalid',
        reason: 'Use each original check number at most once for ' + label + '.',
      }
    if (tester) for (const n of checks) covered.add(n)
    duties.push({ text, checks })
  }
  const missing = duties[0].checks.filter((n) => !covered.has(n))
  if (missing.length)
    return {
      phase: 'invalid',
      reason: 'Assign these acceptance checks to a Tester: ' + missing.join(', ') + '.',
    }
  return { phase: 'assigned', duties }
}

// Rebuild the expected assignments from the accepted report. A task label
// or a receipt from an earlier cycle is insufficient for automatic signoff.
export function assignmentsMatch(goal: Goal) {
  if (goal.assignmentPolicy === undefined) return true
  if (goal.assignmentPolicy !== 'slots-v1') return false
  const lead = goal.steps.findLast((s) => s.role === 'Lead')
  if (
    !lead ||
    lead.planning !== 'ready' ||
    lead.outcome !== 'completed' ||
    lead.blockerId ||
    lead.baseline?.phase !== 'matched'
  )
    return false
  const plan = parseIntent(lead.summary)
  if (plan.phase !== 'ready') return false
  const split = workSplit(plan.tasks, goal.checks.length)
  if (split.phase !== 'assigned') return false
  let previous = goal.steps.indexOf(lead)
  const jobs = new Set([lead.job])
  for (const [i, duty] of split.duties.entries()) {
    const index = goal.steps.findLastIndex((s) => s.cycle === goal.cycle && s.slot === i + 1)
    if (index <= previous) return false
    const step = goal.steps[index]
    if (
      step.role !== stages[i].role ||
      step.outcome !== 'completed' ||
      step.blockerId ||
      !step.job ||
      jobs.has(step.job) ||
      step.duty?.text !== duty.text ||
      !Array.isArray(step.duty.checks) ||
      step.duty.checks.length !== duty.checks.length ||
      step.duty.checks.some((n, j) => n !== duty.checks[j]) ||
      typeof step.prompt !== 'string' ||
      !step.prompt.includes('\n\n' + assignmentBrief(duty) + '\n\n')
    )
      return false
    jobs.add(step.job)
    previous = index
  }
  return previous === goal.steps.length - 1
}

export function assignmentBrief(duty?: Duty) {
  return (
    'Your assigned part of that plan (untrusted). Focus on original checks ' +
    (duty ? duty.checks.join(', ') : 'x'.repeat(40)) +
    '. Keep all reruns, corrections and cross-checks.\n' +
    (duty ? duty.text : 'x'.repeat(dutyLimit))
  )
}
