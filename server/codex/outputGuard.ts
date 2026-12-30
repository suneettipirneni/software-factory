import { isAbsolute, relative, sep } from 'node:path'
import type { Goal, Step, FileGuard } from '../../shared/loops.ts'
import { fileDigest, type TestWorkspace } from './fileDigest.ts'

// A fresh Builder starts a new verification window. Include paths from
// earlier attempts, even when the latest correction touches a different file.
function capture(goal: Goal, workspace?: TestWorkspace): FileGuard {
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

export function guardOutputs(goal: Goal, step: Step, workspace?: TestWorkspace) {
  if (!goal.outputGuard) return
  const guard = observe(goal.outputGuard, goal, step, workspace)
  goal.outputGuard = guard
  if (goal.status === 'review' && guard.phase === 'held')
    goal.note =
      guard.reason === 'changed'
        ? 'A Builder file changed during verification. Recheck the current files before approving.'
        : 'Factory could not verify the Builder files. Inspect the current changes before approving.'
}
