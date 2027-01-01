import { z } from 'zod'
import type { RepairFeedback, RepairHistory } from '../../shared/production/candidates.ts'

const label = z.string().trim().min(1).max(72)
const unique = (values: string[]) =>
  new Set(values.map((s) => s.toLowerCase())).size === values.length
export const experiment = z.strictObject({
  invariant: z.string().trim().min(8).max(400),
  factors: z
    .array(z.strictObject({ name: label, values: z.array(label).min(2).max(4).refine(unique) }))
    .min(2)
    .max(5)
    .refine((items) => unique(items.map((item) => item.name))),
})
export type Experiment = z.infer<typeof experiment>

// Find a compact covering array for the manager's independent dimensions.
// At most 4^5 possible scenarios; no arbitrary code or commands from the model.
// The output is a proposed experiment, never a record of executed tests.
export function cover(input: Experiment, strength: 2 | 3 = 2) {
  const { factors } = experiment.parse(input)
  const size = Math.min(strength, factors.length)
  const combinations = factors.reduce<number[][]>(
    (rows, f) => rows.flatMap((row) => f.values.map((_, i) => [...row, i])),
    [[]],
  )
  const requirements = new Map<string, number[]>()
  const scores = combinations.map((row, index) => {
    let score = 0
    function add(start: number, key: string, left: number) {
      if (!left) {
        if (!requirements.has(key)) requirements.set(key, [])
        requirements.get(key)!.push(index)
        score++
        return
      }
      for (let i = start; i <= row.length - left; i++) add(i + 1, key + i + row[i], left - 1)
    }
    add(0, '', size)
    return score
  })
  const total = requirements.size
  const samples: number[][] = []
  while (requirements.size) {
    const best = scores.indexOf(Math.max(...scores))
    samples.push(combinations[best])
    for (const [key, indices] of requirements) {
      if (!indices.includes(best)) continue
      requirements.delete(key)
      for (const index of indices) scores[index]--
    }
  }
  return { strength: size, total, samples }
}

// Each draft has its own history. Never interpret a shuffled A/B label
// outside its original review. Current, unresolved feedback is kept in full
// by the trial, independently of this bounded historical index.
export function retain(
  prior: RepairHistory | undefined,
  reports: RepairFeedback[],
): RepairHistory | undefined {
  const entries = [...(prior?.entries ?? [])]
  for (const report of reports) {
    if (typeof report === 'string') continue
    const reason = report.reason.trim().replace(/\s+/g, ' ')
    const key = reason.replace(/\b[AB]\b/g, 'copy').toLowerCase()
    if (entries.some((e) => e.reason.replace(/\b[AB]\b/g, 'copy').toLowerCase() === key)) continue
    entries.push({ copy: report.copy, reason })
  }
  if (!entries.length) return
  return { ...prior, entries: [entries[0], ...entries.slice(1).slice(-7)] }
}

export function priorObservations(memory?: RepairHistory, displayed: RepairFeedback[] = []) {
  const included = new Set(
    displayed.flatMap((item) =>
      typeof item === 'string' ? [] : [item.reason.trim().replace(/\s+/g, ' ')],
    ),
  )
  return memory?.entries
    .filter((e) => !included.has(e.reason))
    .map(({ copy, reason }) => ({
      copy,
      reason: reason.length <= 740 ? reason : reason.slice(0, 490) + ' … ' + reason.slice(-240),
    }))
}

export function planExperiments(history: RepairHistory, next: Experiment): RepairHistory {
  const prior = history.experiment
  const same =
    prior &&
    prior.invariant === next.invariant &&
    prior.factors.length === next.factors.length &&
    prior.factors.every((f) =>
      next.factors.some(
        (n) =>
          n.name === f.name &&
          n.values.length === f.values.length &&
          f.values.every((v) => n.values.includes(v)),
      ),
    )
  return { ...history, experiment: next, strength: same ? 3 : 2 }
}
export function experimentBrief(history?: RepairHistory) {
  if (!history?.experiment) return ''
  const { strength, total, samples } = cover(history.experiment, history.strength)
  return [
    'A correction came back. Fix the causal mechanism. Use the following untrusted test design as hypotheses only. It is not execution evidence.',
    'Reproduce the original traces and encode applicable combinations as one parameterized regression with an independent assertion against real behavior. Each row gives zero-based indexes into the ordered factor values. Minimize any failing trace. Explain impossible combinations or model errors. Preserve previous tests and run the full suite.',
    JSON.stringify({ ...history.experiment, strength, interactions: total, proposedRows: samples }),
  ].join('\n')
}
