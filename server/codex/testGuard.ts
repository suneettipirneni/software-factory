import { fileDigest, type TestWorkspace } from './fileDigest.ts'
import type { Goal, Step, FileGuard } from '../../shared/loops.ts'
import { failureSuite, standaloneSuite } from '../../shared/suiteInvocation.ts'

// A second failure may add a watch, never replace the original baseline.
// Once evidence is uncertain, restoring bytes cannot certify the intervening run.
export function checkTests(
  previous: FileGuard,
  step: Step,
  final: boolean,
  workspace?: TestWorkspace,
): FileGuard {
  if (previous.phase === 'held') return previous
  const files = new Map(previous.files.map((f) => [f.path, f.digest]))
  const verify = new Set<string>()
  try {
    if (step.outcome === 'completed')
      for (const suite of step.suites ?? []) {
        const failed = suite.state === 'failed'
        const command = failed
          ? failureSuite(suite.command, !!suite.cases?.length)
          : standaloneSuite(suite.command)
        const path = /^node --test (?:\.\/)?([\w./-]+)$/.exec(command)?.[1]
        if (!path || path.startsWith('-')) continue
        if (failed && !files.has(path)) {
          if (!workspace || files.size >= 8) throw Error()
          files.set(path, fileDigest(workspace, path, 'test'))
        } else if (files.has(path)) verify.add(path)
      }
    for (const path of final ? files.keys() : verify) {
      if (!workspace) throw Error()
      if (fileDigest(workspace, path, 'test') !== files.get(path))
        return { phase: 'held', reason: 'changed', path }
    }
    return {
      phase: final ? 'verified' : 'watching',
      files: Array.from(files, ([path, digest]) => ({ path, digest })),
    }
  } catch {
    return { phase: 'held', reason: 'unavailable' }
  }
}

export function guardReview(next: Goal, step: Step, workspace?: TestWorkspace) {
  if (!next.testGuard) return
  const final =
    next.status === 'review' ||
    (!!next.verificationRetry?.continueWith && next.stall?.job === step.job)
  const guard = checkTests(next.testGuard, step, final, workspace)
  next.testGuard = guard
  if (next.status === 'review' && guard.phase === 'held') {
    next.note =
      guard.reason === 'changed'
        ? 'A previously failing test file changed. Check the assertions before approving.'
        : 'Factory could not verify the original test file. Check the assertions before approving.'
  }
}
