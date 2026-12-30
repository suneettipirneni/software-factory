import assert from 'node:assert/strict'
import test from 'node:test'
import { openStore } from '../server/storage.ts'
import { assertApprovalChanges, assertLaunchEvidence } from '../shared/approval.ts'
import type { LocalState } from '../shared/contracts.ts'
import type { Goal } from '../shared/loops.ts'

type Row = LocalState['tasks'][number]
type Store = ReturnType<typeof openStore>
function row(id = 1): Row {
  return {
    id,
    job: 'job-' + id,
    title: 'Ship',
    repo: 'web',
    branch: 'main',
    stage: 'Done',
    source: 'Codex',
    agent: 'Codex',
    seconds: 0,
    entries: [],
    outcome: 'completed',
    decision: 'Approved',
    acceptance: [{ text: 'Verified', done: true }],
    evidence: '7 tests passed',
  }
}
function review(t: Row): Row {
  return { ...t, stage: 'Review', decision: undefined }
}
function start(db: Store, task: Row) {
  db.start(
    task.job!,
    'read-only',
    task.goal
      ? undefined
      : {
          origin: { source: task.id, repo: task.repo, reporter: 'Builder' },
          prompt: 'Ship',
          access: 'read-only',
          effort: 'medium',
        },
  )
}
function complete(db: Store, t: Row, item?: object) {
  const job = t.job!
  start(db, t)
  if (item)
    db.append(job, 0, JSON.stringify({ type: 'item.completed', item }), undefined, 'running')
  db.append(job, item ? 1 : 0, '{"type":"turn.completed"}', undefined, 'completed')
}
function fixture(t: { after(callback: () => void): void }) {
  const db = openStore('.', ':memory:')
  t.after(() => db.close())
  return db
}

test('dispatch revalidates each approved ancestor against the current job journal', (t) => {
  const db = fixture(t)
  const root = row()
  const middle = { ...row(2), requires: [1] }
  const child = { ...row(3), requires: [2] }
  const dispatch = () => assertLaunchEvidence(child, [root, middle, child], db)
  complete(db, middle)
  assert.throws(dispatch, /prerequisite SF-1\./)
  complete(db, root)
  dispatch()
  const stale = { ...root, job: middle.job }
  assert.throws(
    () => assertLaunchEvidence(child, [stale, middle, child], db),
    /prerequisite SF-1\./,
  )
})

test('recording binds a decision to the actual completed session and job', (t) => {
  const db = fixture(t)
  const task = row()
  const save = (change: Partial<Row> = {}) =>
    assertApprovalChanges([review(task)], [{ ...task, ...change }], db)
  assert.throws(() => save(), /completed Codex job/)
  db.start(task.job!, 'read-only')
  assert.throws(() => save(), /completed Codex job/)
  db.append(task.job!, 0, '{"type":"error"}', undefined, 'failed')
  assert.throws(() => save(), /completed Codex job/)
  complete(db, row(2))
  assert.throws(() => save({ job: row(2).job }), /saved session/)
  assert.throws(() => assertApprovalChanges([], [row(2)], db), /saved session/)
  assert.throws(() => save({ source: 'Demo', job: undefined }), /completed delivery/)
  start(db, { ...task, job: 'broken' })
  db.append('broken', 0, '{"type":"item.started"}', undefined, 'completed')
  const broken = { ...task, job: 'broken' }
  assert.throws(() => assertApprovalChanges([review(broken)], [broken], db), /journal/)
})

test('reject incomplete proof, unresolved or deleted threads and changed proof after a decision', (t) => {
  const db = fixture(t)
  const task = row()
  complete(db, task)
  const submit = (change: Partial<Row>) =>
    assertApprovalChanges([review(task)], [{ ...task, ...change }], db)
  submit({})
  for (const patch of [
    { following: true },
    { stage: 'Review' as const },
    { outcome: 'failed' },
    { side: true },
    { job: undefined },
    { evidence: '  ' },
    { acceptance: [] },
    { acceptance: [{ text: ' ', done: true }] },
    { acceptance: [{ text: 'Verify', done: false }] },
    { comments: [{ resolved: false }] },
    { comments: [{ resolved: true, replyDraft: 'Draft' }] },
  ])
    assert.throws(() => submit(patch))
  const before = [{ ...review(task), comments: [{ id: 'a', resolved: false }] }]
  assert.throws(() => assertApprovalChanges(before, [task], db), /existing review/)
  assertApprovalChanges(before, [{ ...task, comments: [{ id: 'a', resolved: true }] }], db)
  assert.throws(() => assertApprovalChanges([task], [{ ...task, evidence: '' }], db), /evidence/)
})

test('failure explanation uses the current durable turn even if renderer omits all tools', (t) => {
  const db = fixture(t)
  const items = [
    { type: 'command_execution', exit_code: 1 },
    { type: 'mcp_tool_call', status: 'completed', result: { isError: true } },
    { type: 'file_change', status: 'failed' },
  ]
  for (const [id, item] of items.entries()) {
    const task = row(id)
    complete(db, task, item)
    const save = (failureNote: unknown) =>
      // Check the runtime guard even for malformed historical journals.
      assertApprovalChanges([review(task)], [{ ...task, failureNote } as Row], db)
    for (const note of [undefined, ' ', true]) assert.throws(() => save(note), /Explain failed/)
    save('Fixed and rechecked')
  }
  const clean = row(10)
  complete(db, clean, { type: 'command_execution', exit_code: 0 })
  assertApprovalChanges(
    [review(clean)],
    [{ ...clean, base: 1, entries: [{ kind: 'tool', text: 'old', toolState: 'output-error' }] }],
    db,
  )
})

test('reopened ancestors block new decisions transitively and leave unrelated history intact', (t) => {
  const db = fixture(t)
  const parent = row()
  const middle = { ...row(2), requires: [1] }
  const child = { ...row(3), requires: [2] }
  for (const item of [parent, middle, child]) complete(db, item)
  const before = [parent, middle, review(child)]
  assertApprovalChanges(before, [parent, middle, child], db)
  const reopened = [review(parent), middle, review(child)]
  assertApprovalChanges(before, reopened, db)
  assert.throws(
    () => assertApprovalChanges(reopened, [review(parent), middle, child], db),
    /Waiting.*SF-1/,
  )
  assert.throws(
    () => assertApprovalChanges(reopened, [review(parent), middle, row(3)], db),
    /Prerequisites changed/,
  )
  const legacy = { ...row(9), job: undefined, evidence: undefined }
  assertApprovalChanges(
    [legacy],
    [
      { ...legacy, pinned: true },
      { ...row(10), source: 'Demo', job: undefined },
    ],
    db,
  )
})

test('goal ownership survives stripped identifiers and only the completed final Reviewer can approve', (t) => {
  const db = fixture(t)
  const builder = { ...row(), goal: 'goal' }
  const final = { ...row(2), goal: 'goal' }
  const step = {
    started: 1,
    prompt: '',
    cycle: 1,
    commands: [],
    files: [],
    failed: 0,
    outcome: 'completed',
  }
  const goal: Goal = {
    id: 'goal',
    title: 'Ship',
    instructions: 'Fix',
    repo: 'web',
    checks: ['Verified'],
    budget: 1,
    cycle: 1,
    write: true,
    status: 'review',
    note: '',
    feedback: [],
    next: 'Reviewer',
    started: 1,
    steps: [
      { ...step, id: 1, job: builder.job!, role: 'Builder' },
      { ...step, id: 2, job: final.job!, role: 'Reviewer' },
    ],
  }
  for (const [index, task] of [builder, final].entries()) {
    const pending = { ...goal.steps[index], outcome: undefined }
    db.saveGoal({ ...goal, status: 'running', steps: [...goal.steps.slice(0, index), pending] })
    complete(db, task)
  }
  db.saveGoal(goal)
  const approve = (task: Row) => assertApprovalChanges([review(task)], [task], db)
  approve(final)
  const file = {
    id: crypto.randomUUID(),
    job: builder.job!,
    name: 'cart.webm',
    bytes: 128,
    caption: 'Demo',
    created: 1,
  }
  const visual = {
    ...goal,
    visualReview: true as const,
    steps: [{ ...goal.steps[0], artifacts: [file] }, goal.steps[1]],
  }
  db.saveGoal(visual)
  const signed: Row = {
    ...final,
    visualDecision: { kind: 'recording', job: builder.job!, file: file.id },
  }
  assert.throws(() => approve(final), /Confirm the demo/)
  approve(signed)
  const upload = {
    repo: goal.repo,
    goal: goal.id,
    job: final.job!,
    source: final.id,
    base64: Buffer.concat([Buffer.from([26, 69, 223, 163]), Buffer.from('webm-fixture')]).toString(
      'base64',
    ),
  }
  for (const patch of [
    { source: builder.id },
    { job: builder.job },
    { repo: 'elsewhere' },
    { goal: 'other' },
    { base64: 'bad' },
  ]) {
    assert.throws(() => db.reviewClips(goal.repo, { ...upload, ...patch }))
  }
  assert.throws(() => db.reviewClips('elsewhere', upload))
  assert.deepEqual(db.operatorClips(final.job!), [])
  const [clip] = db.reviewClips(goal.repo, upload)
  assert.deepEqual(db.reviewClips(goal.repo, upload), [clip])
  const covered: Row = {
    ...final,
    visualDecision: {
      kind: 'coverage',
      reviewer: final.job!,
      rows: [{ text: 'Verified', evidence: { kind: 'operator', job: final.job!, file: clip.id } }],
    },
  }
  approve(covered)
  assert.throws(
    () =>
      approve({
        ...covered,
        visualDecision: {
          kind: 'coverage',
          reviewer: final.job!,
          rows: [
            { text: 'Verified', evidence: { kind: 'operator', job: final.job!, file: file.id } },
          ],
        },
      }),
    /every check/,
  )
  db.saveGoal({ ...visual, status: 'running' })
  assert.throws(() => db.reviewClips(goal.repo, upload))
  db.saveGoal(visual)
  db.saveGoal({
    ...visual,
    steps: [{ ...visual.steps[0], artifacts: [{ ...file, name: 'cart.png' }] }, visual.steps[1]],
  })
  assert.throws(() => approve(signed), /No Builder recording/)
  assert.throws(
    () => approve({ ...final, visualDecision: { kind: 'alternative', reason: '  ' } }),
    /No Builder recording/,
  )
  approve({ ...final, visualDecision: { kind: 'alternative', reason: 'Checked the live cart.' } })
  db.saveGoal(goal)
  assert.throws(() => approve(builder), /intermediate/)
  assert.throws(() => approve({ ...builder, goal: undefined }), /checkpoint/)
  assert.throws(() => approve({ ...final, goal: 'different' }), /checkpoint/)
  assert.throws(
    () => approve({ ...final, acceptance: [{ text: 'Replacement', done: true }] }),
    /goal checks/,
  )
  const revised: Goal = {
    ...goal,
    cycle: 2,
    budget: 2,
    feedback: ['Cover empty cart'],
    guides: [
      { receipt: 'guide', thread: 'goal', revision: true, job: 'earlier', index: 0, created: 1 },
    ],
    steps: [
      ...goal.steps.slice(0, 1),
      { ...step, id: 3, job: 'earlier', role: 'Reviewer' },
      { ...goal.steps[1], cycle: 2 },
    ],
  }
  db.saveGoal(revised)
  assert.throws(() => approve(final), /goal checks/)
  approve({
    ...final,
    acceptance: [
      ...final.acceptance!,
      { text: 'Verify all changes requested on SF-3 · Cycle 1', done: true },
    ],
  })
  db.saveGoal({ ...goal, status: 'exhausted' })
  assert.throws(() => approve(final), /Verification/)
})

test('retained unverifiable approvals cannot authorize new dependent work', (t) => {
  const db = fixture(t)
  const child = { ...row(3), requires: [2] }
  complete(db, child)
  const middle = { ...row(2), requires: [1] }
  complete(db, middle)
  const orphan = row(1)
  const saved = [orphan, middle, review(child)]
  assertApprovalChanges(saved, [orphan, middle, { ...review(child), pinned: true }], db)
  assert.throws(
    () => assertApprovalChanges(saved, [orphan, middle, child], db),
    /prerequisite SF-1/,
  )
})
