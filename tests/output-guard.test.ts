import assert from 'node:assert/strict'
import {
  chmodSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { guardOutputs } from '../server/codex/outputGuard.ts'
import type { Goal, Step } from '../shared/loops.ts'

function setup(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-output-check-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const workspace = { cwd, check: () => {} }
  const goal = {
    steps: [],
    status: 'running',
    outputGuard: { phase: 'watching', files: [] },
  } as unknown as Goal
  function complete(role: Step['role'], files: string[] = []) {
    const step = { role, files } as Step
    goal.steps.push(step)
    goal.status = role === 'Reviewer' ? 'review' : 'running'
    guardOutputs(goal, step, workspace)
    return goal.outputGuard!
  }
  return { cwd, workspace, complete }
}
test('verification binds file mode, deduplicates paths and carries earlier work across cycles', (t) => {
  const { cwd, complete } = setup(t)
  const path = join(cwd, 'cart.ts')
  writeFileSync(path, 'content', { mode: 0o600 })
  const first = complete('Builder', [path, './cart.ts', 'cart.ts'])
  assert.ok(first.phase === 'watching')
  assert.equal(first.files.length, 1)
  assert.equal(first.files[0].path, 'cart.ts')
  assert.ok(!JSON.stringify(first).includes('content'))
  chmodSync(path, 0o700)
  const held = complete('Tester')
  assert.deepEqual(held, { phase: 'held', reason: 'changed', path: 'cart.ts' })
  chmodSync(path, 0o600)
  assert.deepEqual(complete('Reviewer'), held)
  writeFileSync(join(cwd, 'page.css'), 'body{}')
  const next = complete('Builder', ['page.css'])
  assert.ok(next.phase === 'watching')
  assert.equal(next.files.length, 2)
  writeFileSync(path, 'changed')
  assert.deepEqual(complete('Reviewer'), held)
})
test('unsafe, missing and excessive output sets cannot authorize automatic review', (t) => {
  const { cwd } = setup(t)
  writeFileSync(join(cwd, 'test.ts'), 'unchanged')
  symlinkSync('test.ts', join(cwd, 'link.ts'))
  writeFileSync(join(cwd, 'original'), 'data')
  linkSync(join(cwd, 'original'), join(cwd, 'copy'))
  writeFileSync(join(cwd, 'credentials.json'), 'private')
  mkdirSync(join(cwd, 'child', '.git'), { recursive: true })
  writeFileSync(join(cwd, 'child', 'file'), 'text')
  writeFileSync(join(cwd, 'large'), Buffer.alloc(524289))
  const many = Array.from({ length: 17 }, (_, i) => 'file' + i)
  for (const file of many) writeFileSync(join(cwd, file), 'text')
  for (const paths of [
    ['link.ts'],
    ['copy'],
    ['credentials.json'],
    ['child/file'],
    ['missing'],
    ['large'],
    ['../file'],
    ['child/../test.ts'],
    [join(tmpdir(), 'external')],
    many,
  ]) {
    // Capture each batch separately so an earlier invalid name cannot mask the next case.
    const goal = {
      steps: [{ role: 'Builder', files: paths }],
      outputGuard: { phase: 'watching', files: [] },
    } as unknown as Goal
    guardOutputs(goal, goal.steps[0], { cwd, check() {} })
    assert.deepEqual(goal.outputGuard, { phase: 'held', reason: 'unavailable' }, paths.join(','))
  }
})
test('loss of checkout identity holds the decision even after the checkout returns', (t) => {
  const { cwd, workspace, complete } = setup(t)
  writeFileSync(join(cwd, 'test.ts'), 'text')
  complete('Builder', ['test.ts'])
  workspace.check = () => {
    throw Error('private file location')
  }
  assert.deepEqual(complete('Tester'), { phase: 'held', reason: 'unavailable' })
  workspace.check = () => {}
  assert.deepEqual(complete('Reviewer'), { phase: 'held', reason: 'unavailable' })
})
