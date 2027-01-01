// In-memory boundaries. These scripts supply well-formed ballots only.
// Schema rejection is exercised in the disk-backed candidate suite.
export const verification = { parse: String }
export const modelId = { safeParse: () => ({ success: true }) }
const field = {
  trim: () => field,
  min: () => field,
  max: () => field,
  optional: () => field,
  regex: () => field,
  positive: () => field,
}
export const z = {
  enum: () => field,
  array: () => field,
  string: () => field,
  number: () => field,
  strictObject: () => ({ refine: () => ({ safeParse: (data: unknown) => ({ data }) }) }),
}
export const sensitive = /never-in-fixtures/
export const decisionJSON = JSON.parse
export class TestDeletion extends Error {}
export { createHash } from 'node:crypto'
export const randomInt = () => trial.first
export const trial = {
  first: 0,
  turn: async (_slot: number, _prompt: string): Promise<string[]> => [],
}
let sequence = 0
const copies = new Map<string, string>()
export const temporary = (work: (root: string) => unknown) => work('trial-' + ++sequence)
export function checkout(_options: unknown, dir: string, patch: string) {
  copies.set(dir, patch)
  return async () => copies.get(dir)
}
export async function isolatedTurn(
  options: { models: string[] },
  dir: string,
  access: string,
  worker: string,
  prompt: string,
) {
  const slot = options.models.indexOf(worker)
  if (access === 'workspace-write' && slot < 2)
    copies.set(dir, (copies.get(dir) || String(slot)) + '+')
  return trial.turn(slot, prompt)
}
