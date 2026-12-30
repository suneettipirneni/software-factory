import { outputHold } from '../../shared/automaticReview.ts'
import { isAbsolute, relative, sep } from 'node:path'
import type { Goal, Step, FileGuard } from '../../shared/loops.ts'
import { fileDigest, type TestWorkspace } from './fileDigest.ts'

// A fresh Builder starts a new verification window. Include paths from
// earlier attempts, even when the latest correction touches a different file.
export function capture(
  goal: Goal,
  workspace?: TestWorkspace,
): Extract<FileGuard, { files: unknown }> {
  const paths = new Set<string>()
  for (const step of goal.steps) {
    if (step.role !== 'Builder') continue
    for (const raw of step.files) {
      if (!workspace || !raw || raw.length > 4096 || raw.split(/[\\/]/).includes('..'))
        throw Error()
      const path = (isAbsolute(raw) ? relative(workspace.cwd, raw) : raw)
        .split(sep)
        .join('/')
        .replace(/^\.\//, '')
      if (path.length > 512) throw Error()
      paths.add(path)
      if (paths.size > 16) throw Error()
    }
  }
  const files = []
  for (const path of paths) {
    if (!workspace) throw Error()
    files.push({ path, digest: fileDigest(workspace, path, 'output') })
  }
  return { phase: 'watching', files }
}

function observe(
  previous: FileGuard,
  goal: Goal,
  step: Step,
  workspace?: TestWorkspace,
): FileGuard {
  try {
    if (step.role === 'Builder') return capture(goal, workspace)
    if (previous.phase === 'held' || step.role === 'Lead') return previous
    for (const file of previous.files) {
      if (!workspace) throw Error()
      if (fileDigest(workspace, file.path, 'output') !== file.digest)
        return { phase: 'held', reason: 'changed', path: file.path }
    }
    return { phase: goal.status === 'review' ? 'verified' : 'watching', files: previous.files }
  } catch {
    return { phase: 'held', reason: 'unavailable' }
  }
}

export type CheckoutRead = { phase: 'sampled'; digest: string } | { phase: 'unavailable' }

export async function readCheckout(read: () => Promise<string>): Promise<CheckoutRead> {
  try {
    return { phase: 'sampled', digest: await read() }
  } catch {
    return { phase: 'unavailable' }
  }
}

function compareCheckout(
  previous: FileGuard,
  guard: FileGuard,
  step: Step,
  read?: CheckoutRead,
): FileGuard {
  if (guard.phase === 'held' || step.role === 'Lead') return guard
  // An interrupted read cannot be reconstructed at restart. Only another
  // Builder followed by fresh independent checks can establish a new baseline.
  if (read?.phase !== 'sampled') return { phase: 'held', reason: 'checkout-unavailable' }
  if (step.role !== 'Builder') {
    if (previous.phase === 'held' || !previous.checkout)
      return { phase: 'held', reason: 'checkout-unavailable' }
    if (previous.checkout !== read.digest) return { phase: 'held', reason: 'checkout-changed' }
  }
  return { ...guard, checkout: read.digest }
}

export function guardOutputs(
  goal: Goal,
  step: Step,
  workspace?: TestWorkspace,
  read?: CheckoutRead,
) {
  if (!goal.outputGuard) return
  const previous = goal.outputGuard
  const files = observe(previous, goal, step, workspace)
  const guard =
    workspace?.checkout || (previous.phase !== 'held' && previous.checkout)
      ? compareCheckout(previous, files, step, read)
      : files
  goal.outputGuard = guard
  const hold = outputHold(goal)
  if (goal.status === 'review' && hold) goal.note = hold.note
}
