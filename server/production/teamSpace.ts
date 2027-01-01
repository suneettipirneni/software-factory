import { lstatSync } from 'node:fs'
import { mkdtemp, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { disposeTrialFolder } from './dispose.ts'

// A capability, never a caller-supplied path. One live builder stage owns
// this directory until every process has settled, including cancellation.
const allocated = new WeakMap<TeamSpace, { root: string; ino: bigint; dev: bigint }>()
export type TeamSpace = { close: () => Promise<void> }
export function teamDirectory(space: TeamSpace) {
  const expected = allocated.get(space)
  if (expected) {
    const current = lstatSync(expected.root, { bigint: true, throwIfNoEntry: false })
    if (current?.isDirectory() && current.dev === expected.dev && current.ino === expected.ino)
      return expected.root
  }
  throw Error('The shared working folder has changed or closed.')
}
export async function openTeamSpace() {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'factory-scratch-'))
  const { ino, dev } = lstatSync(root, { bigint: true })
  const space: TeamSpace = {
    async close() {
      if (!allocated.has(space)) return
      teamDirectory(space)
      allocated.delete(space)
      await disposeTrialFolder(root)
    },
  }
  allocated.set(space, { root, ino, dev })
  return space
}
