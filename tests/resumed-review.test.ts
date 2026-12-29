import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewScope, reviewPath, reviewDecision } from '../src/transcript/delivery.ts'
import { reviewEvidence } from '../src/transcript/reviewEvidence.ts'
import { codexStream } from '../src/transcript/stream.ts'
import { outdated, reviewDraft } from '../src/transcript/threads.ts'
import type { Task, PatchNote } from '../src/tasks/types.ts'

const file = '/private/var/folders/long/project/ledger.mjs'
test('failed tools, interrupted commands and declined changes all expose the disposition field', async () => {
  const task = { ...resumed(), base: 0 }
  const stream = codexStream((entries) => {
    task.entries = entries
  })
  for (const item of [
    {
      id: 'tool',
      type: 'mcp_tool_call',
      tool: 'Browser',
      status: 'completed',
      result: { isError: true },
    },
    {
      id: 'cmd',
      type: 'command_execution',
      command: 'pnpm test',
      exit_code: null,
      status: 'cancelled',
    },
    {
      id: 'edit',
      type: 'file_change',
      changes: [{ path: 'a.ts', diff: '+1' }],
      status: 'declined',
    },
  ])
    stream.write(JSON.stringify({ type: 'item.completed', item }))
  await stream.close()
  const results = reviewEvidence(task, [])
  assert.equal(results.length, 3)
  assert.ok(results.every((row) => row.failed))
  const decision = reviewDecision(task, results.length, [])
  assert.ok(decision.phase === 'blocked' && decision.target === 'failure')
  assert.ok(!task.entries.some((entry) => entry.kind === 'diff'))
})
const tests = '/private/var/folders/long/project/ledger.test.mjs'
const comment: PatchNote = {
  id: 'n',
  path: file,
  index: 0,
  body: 'Add boundary test',
  resolved: false,
}
function resumed(): Task {
  return {
    id: 147,
    title: 'Clamp discounts',
    repo: 'repair',
    branch: 'main',
    source: 'Codex',
    agent: 'Codex',
    seconds: 7,
    stage: 'Review',
    outcome: 'completed',
    base: 4,
    entries: [
      { kind: 'user', text: 'Repair' },
      { kind: 'diff', text: file, detail: '+clamp' },
      { kind: 'tool', text: 'Run node --test', toolState: 'output-error', detail: 'first failure' },
      { kind: 'user', text: 'Add a test' },
      { kind: 'diff', text: tests, detail: '+boundary' },
      {
        kind: 'tool',
        text: 'Run git status --short && cat ledger.test.mjs',
        toolState: 'output-available',
        detail: 'source',
      },
      {
        kind: 'tool',
        text: 'Run node --test ledger.test.mjs && git diff --check',
        toolState: 'output-available',
        detail: '3 passed',
      },
    ],
    acceptance: [{ text: 'Boundary', done: true }],
    evidence: '3 passed',
  }
}
test('review counts both ledger files but verification only includes checks from this turn', () => {
  const task = resumed()
  const scope = reviewScope(task)
  assert.equal(scope.resumed, true)
  assert.deepEqual([...scope.files], [file, tests])
  assert.equal(scope.tools.length, 2)
  const evidence = reviewEvidence(task, [])
  assert.deepEqual(
    evidence.map((e) => [e.failed, e.output]),
    [[false, '3 passed']],
  )
  task.entries.splice(4)
  assert.equal(reviewScope(task).files.size, 1)
  assert.deepEqual(reviewEvidence(task, []), [])
})
test('raw path and patch identity survive display shortening and a stale comment still blocks approval', () => {
  const task = resumed()
  assert.equal(reviewPath(file), 'ledger.mjs')
  assert.equal(reviewPath('C:\\work\\ledger.mjs'), 'ledger.mjs')
  assert.equal(reviewPath('src/ledger.mjs'), 'src/ledger.mjs')
  task.comments = [comment]
  task.entries.push({ kind: 'diff', text: '/another/ledger.mjs', detail: '+other' })
  assert.equal(outdated(task.entries, comment), false)
  task.entries.push({ kind: 'diff', text: file, detail: '+revised' })
  assert.equal(reviewScope(task).files.size, 3)
  assert.equal(outdated(task.entries, comment), true)
  assert.ok(reviewDraft(task).includes(file))
  assert.match(reviewDraft(task), /outdated patch/)
  assert.equal(reviewDecision(task, 0, []).phase, 'blocked')
  task.comments = [{ ...comment, resolved: true }]
  assert.equal(reviewDecision(task, 0, []).phase, 'ready')
})
test('approval state tracks interrupted turn, retry, dependencies and fresh evidence', () => {
  const task = resumed()
  const phase = () => reviewDecision(task, 0, []).phase
  task.outcome = 'interrupted'
  assert.equal(phase(), 'blocked')
  task.following = true
  assert.equal(phase(), 'working')
  task.following = false
  task.outcome = 'completed'
  task.evidence = undefined
  assert.equal(phase(), 'blocked')
  task.evidence = 'Reran tests'
  assert.equal(reviewDecision(task, 0, [12]).phase, 'blocked')
  assert.equal(reviewDecision(task, 0, [], 'Waiting for Tester').phase, 'blocked')
  assert.equal(reviewDecision(task, 1, []).phase, 'blocked')
  task.failureNote = 'Rechecked'
  assert.equal(reviewDecision(task, 1, []).phase, 'ready')
  task.stage = 'Done'
  assert.equal(phase(), 'recorded')
})
