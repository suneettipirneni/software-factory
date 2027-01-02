import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { createProject } from '../desktop/newProject.ts'
import {
  repairDecision,
  repairHistory,
  retryObservations,
} from '../server/production/reviewRecovery.ts'
import { conversationalModels, separateSessions } from '../shared/production/modelAssignment.ts'

test('repair history skips setup failures, deduplicates and bounds prior customer cases', () => {
  const qa = (error: string) => ({ stage: 'Acceptance review', error })
  const history = repairHistory([
    qa('Duplicate draft'),
    { stage: 'split', error: 'private command' },
    qa('Stale list'),
    qa('Duplicate draft'),
    { stage: 'Browser QA', error: 'Focus lost' },
  ])
  assert.deepEqual(history, {
    count: 4,
    current: ['Focus lost'],
    earlier: ['Duplicate draft', 'Stale list'],
  })
  assert.deepEqual(repairHistory([qa('same'), qa('same')]).earlier, [])
  assert.equal(
    repairHistory(Array.from({ length: 20 }, (_, i) => qa(i + 'x'.repeat(1000)))).earlier.join('')
      .length,
    3200,
  )
})

test('new project starts on a clean empty commit, never overwrites and rejects a nested repository', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'factory-setup-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = await createProject(join(root, 'Library desk'))
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim()
  assert.equal(git('ls-tree', 'HEAD'), '')
  assert.equal(git('status', '--porcelain'), '')
  writeFileSync(join(folder, 'keep.txt'), 'local changes')
  await assert.rejects(createProject(folder), /already in use/)
  await assert.rejects(createProject(join(folder, 'Nested')), /subfolder of “Library desk”/)
  assert.equal(existsSync(join(folder, 'Nested')), false)
  assert.equal(readFileSync(join(folder, 'keep.txt'), 'utf8'), 'local changes')
})
test('the repair loop escalates a repeat once, survives reload and keeps different device checks independent', () => {
  const finding = {
    stage: 'QA',
    browser: 'desktop' as const,
    summary: 'Wrong currency',
    patch: 'a',
  }
  const first = repairDecision(new Set(), finding, true)
  assert.equal(first.type, 'repair')
  const repeat = repairDecision(first.checks, { ...finding, patch: 'b' }, true)
  assert.equal(repeat.type, 'diagnose')
  const previous = new Set<string>(JSON.parse(JSON.stringify([...repeat.checks])))
  assert.equal(repairDecision(previous, { ...finding, patch: 'c' }, true).type, 'stalled')
  assert.equal(repairDecision(previous, { ...finding, browser: 'narrow' }, true).type, 'repair')
  assert.equal(repairDecision(previous, { ...finding, blocked: true }, true).type, 'blocked')
})
test('prefer distinct model seats and allow only deterministic conversational fallback assignments', () => {
  for (const [i, expected] of ['aaaa', 'abba', 'aabc', 'abcd'].entries()) {
    const seats = conversationalModels([...'abcd'].slice(0, i + 1))
    assert.equal(seats.join(''), expected)
    assert.equal(separateSessions(seats), i < 3)
  }
  assert.equal(separateSessions([...'aabb']), false)
  assert.equal(separateSessions([...'aaaA']), false)
  assert.equal(separateSessions([]), false)
})

test('replanning keeps a bounded set of customer observations without diagnostics or duplicates', () => {
  const history = repairHistory([
    { stage: 'split', error: 'private ballot' },
    { stage: 'Browser QA', error: 'older defect' },
    { stage: 'Product review', error: 'new defect', cases: ['new defect', 'other exit'] },
    { stage: 'research', error: 'internal setup' },
  ])
  assert.deepEqual(retryObservations(history), ['new defect', 'other exit', 'older defect'])
  const long = Array.from({ length: 50 }, (_, i) => i + 'a'.repeat(800))
  const observations = retryObservations({ ...history, current: long })
  assert.ok(observations.join('').length <= 3200)
  assert.ok(observations.every((item) => item.length <= 600))
})
