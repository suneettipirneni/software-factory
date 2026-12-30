import { createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs'
import { join } from 'node:path'
import type { Goal, Step, TestGuard } from '../../shared/loops.ts'
import { failureSuite, standaloneSuite } from '../../shared/suiteInvocation.ts'
import { sensitive } from '../untracked.ts'

export type TestWorkspace = { cwd: string; check: () => void }

// Only inspect bounded literal files in the pinned checkout. Never execute
// commands from the transcript or include file contents in goal history.
function digest(workspace: TestWorkspace, path: string) {
  const parts = path.split('/')
  if (
    !constants.O_NOFOLLOW ||
    sensitive.test(path) ||
    parts.length > 12 ||
    parts.some((p) => !/^\w[\w.-]*$/.test(p)) ||
    !/\.[cm]?[jt]sx?$/.test(path)
  )
    throw Error()
  workspace.check()
  const root = realpathSync(workspace.cwd)
  const file = join(root, ...parts)
  function inspect() {
    let dir = root
    for (const part of parts.slice(0, -1)) {
      dir = join(dir, part)
      if (!lstatSync(dir).isDirectory() || lstatSync(join(dir, '.git'), { throwIfNoEntry: false }))
        throw Error()
    }
    const s = lstatSync(file, { bigint: true })
    if (!s.isFile() || s.nlink !== 1n || s.size > 524288n || realpathSync(file) !== file)
      throw Error()
    return s
  }
  const before = inspect()
  function same(s: typeof before) {
    if (
      s.dev !== before.dev ||
      s.ino !== before.ino ||
      s.size !== before.size ||
      s.ctimeNs !== before.ctimeNs ||
      s.mtimeNs !== before.mtimeNs
    )
      throw Error()
  }
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    same(fstatSync(fd, { bigint: true }))
    const bytes = Buffer.alloc(Number(before.size))
    if (readSync(fd, bytes) !== bytes.length) throw Error()
    same(inspect())
    workspace.check()
    return createHash('sha256').update(bytes).digest('hex')
  } finally {
    closeSync(fd)
  }
}

// A second failure may add a watch, never replace the original baseline.
// Once evidence is uncertain, restoring bytes cannot certify the intervening run.
export function checkTests(
  previous: TestGuard,
  step: Step,
  final: boolean,
  workspace?: TestWorkspace,
): TestGuard {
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
          files.set(path, digest(workspace, path))
        } else if (files.has(path)) verify.add(path)
      }
    for (const path of final ? files.keys() : verify) {
      if (!workspace) throw Error()
      if (digest(workspace, path) !== files.get(path))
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
  const guard = checkTests(next.testGuard, step, next.status === 'review', workspace)
  next.testGuard = guard
  if (next.status === 'review' && guard.phase === 'held') {
    next.note =
      guard.reason === 'changed'
        ? 'A previously failing test file changed. Check the assertions before approving.'
        : 'Factory could not verify the original test file. Check the assertions before approving.'
  }
}
