import { z } from 'zod'

export const timeBudget = z.strictObject({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,47}$/, 'Use a short lowercase name such as cold-start.'),
  maxMs: z.number().positive().max(3_600_000),
})
export type TimeBudget = z.infer<typeof timeBudget>

// Match only the test reporter's dedicated sample lines. Node's TAP reporter
// prefixes console output with "# ". One malformed sample invalidates the set
// so a slow or non-finite measurement cannot quietly disappear.
export function medianMs(output: string, name: string): number | undefined {
  const samples: number[] = []
  for (const line of output.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/)) {
    const fields = line.trim().replace(/^#\s+/, '').split(/\s+/)
    if (fields[0] !== 'FACTORY_MS' || fields[1] !== name) continue
    if (fields.length !== 3 || !/^\d+(?:\.\d+)?$/.test(fields[2])) return
    const value = Number(fields[2])
    if (!Number.isFinite(value)) return
    samples.push(value)
  }
  if (samples.length < 3) return
  samples.sort((a, b) => a - b)
  const middle = Math.floor(samples.length / 2)
  return samples.length % 2
    ? samples[middle]
    : samples[middle - 1] + (samples[middle] - samples[middle - 1]) / 2
}
