import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { automaticDelivery } from '../server/db/automaticDelivery.ts'
import { reconcileAdmissions } from '../server/db/admissions.ts'
import { task } from '../shared/contracts.ts'
import { openStore } from '../server/storage.ts'
import { startFactory } from '../server/service.ts'
import { automaticReview, freezeTeam } from '../shared/pipelines.ts'
import type { Goal } from '../shared/loops.ts'
import { goalTask } from '../src/goals/goalTask.ts'

test('unattended review retries a failed criterion, records once and respects reopening', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'factory-unattended-')))
  const previous = process.env.FACTORY_DB
  const file = join(dir, 'journal.sqlite')
  process.env.FACTORY_DB = file
  const start = () =>
    startFactory(dir, 0, resolve('tests'), resolve('tests/fixtures/codex'), 0, join(dir, 'trees'))
  let service = await start()
  const db = new DatabaseSync(file, { readOnly: true })
  t.after(() => {
    db.close()
    service.close()
    if (previous === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = previous
    rmSync(dir, { recursive: true, force: true })
  })
  async function post(path: string, body: unknown, headers = {}) {
    const response = await fetch(service.url + '/api/' + path, {
      method: 'POST',
      headers: {
        Origin: service.url,
        Connection: 'close',
        'Content-Type': 'application/json',
        'X-Factory': '1',
        ...headers,
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) assert.fail(await response.text())
    return response
  }
  const { project: repo } = await (await post('info', {})).json()
  await post('goals', {
    action: 'start',
    input: {
      title: 'Enforce criterion retries',
      repo,
      instructions: 'Check cart pricing',
      checks: ['Price is correct', 'Empty cart works'],
      budget: 2,
      write: false,
      reviewBuilders: false,
      factoryFlow: 'automatic-v1',
      pipeline: freezeTeam(automaticReview, []),
    },
  })
  const checkpoint = (): Goal =>
    JSON.parse(String(db.prepare('SELECT body FROM goals').get()?.body))
  const pending = () => db.prepare('SELECT body FROM session_admissions').all()
  for (let i = 0; i < 300 && checkpoint().status === 'running'; i++) await delay(100)
  const goal = checkpoint()
  assert.equal(goal.status, 'review', goal.steps.at(-1)?.summary)
  assert.doesNotMatch(goal.note, /approval pending/i)
  assert.equal(goal.steps[0].baseline?.phase, 'matched')
  assert.equal(goal.steps.length, 11)
  assert.equal(pending().length, 1)
  const receipt = JSON.parse(String(pending()[0].body))
  assert.equal(receipt.decision, 'Approved')
  assert.equal(receipt.reviewAutomation, 'approved')
  assert.match(receipt.evidence, /Empty cart verified/)
  assert.ok(receipt.entries.length > 1)
  // Exercise rejected transitions against the same real journal.
  const prior = structuredClone(goal)
  prior.status = 'running'
  const last = prior.steps.at(-1)!
  delete last.outcome
  delete last.summary
  const live = task.parse(goalTask(goal, 10))
  const journal = {
    find: (id: string) => {
      const row = db.prepare('SELECT owner,access,outcome FROM jobs WHERE id=?').get(id)!
      return {
        id,
        owner: JSON.parse(String(row.owner)),
        access: row.access as 'read-only' | 'workspace-write',
        outcome: String(row.outcome),
      }
    },
    events: (id: string) =>
      db
        .prepare('SELECT body FROM events WHERE job=? ORDER BY seq')
        .all(id)
        .map((r) => String(r.body)),
  }
  assert.equal(automaticDelivery(prior, goal, [live], journal)?.decision, 'Approved')
  const stripped = structuredClone(goal)
  delete stripped.steps.findLast((s) => s.slot === 2)!.suites
  assert.equal(automaticDelivery(prior, stripped, [live], journal), undefined)
  const { reviewState } = await import('../shared/automaticReview.ts')
  for (const tamper of [
    'missing',
    'wrong checks',
    'foreign task',
    'stale cycle',
    'wrong prompt',
    'changed plan',
  ]) {
    const changed = structuredClone(goal)
    const behavior = changed.steps.find((s) => s.slot === 2 && s.cycle === changed.cycle)!
    if (tamper === 'missing') delete behavior.duty
    if (tamper === 'wrong checks') behavior.duty!.checks = [2]
    if (tamper === 'foreign task') behavior.duty!.text = 'Unrelated work'
    if (tamper === 'stale cycle') behavior.cycle--
    if (tamper === 'wrong prompt') behavior.prompt = changed.steps.at(-2)!.prompt
    if (tamper === 'changed plan')
      changed.steps[0].summary = changed.steps[0].summary!.replace(
        'test the checkout minimum',
        'test the maximum',
      )
    assert.equal(automaticDelivery(prior, changed, [live], journal), undefined, tamper)
    assert.equal(
      reviewState(changed, [{ ...live, following: false, stage: 'Review', outcome: 'completed' }])
        .phase,
      'manual',
      tamper,
    )
  }
  assert.equal(automaticDelivery(goal, goal, [], journal), undefined)
  assert.equal(automaticDelivery(prior, { ...goal, visualReview: true }, [], journal), undefined)
  for (const patch of [
    { feedback: 'Please revise' },
    { acceptance: [] },
    { evidence: 'Notes' },
    { reviewAutomation: 'reopened' as const },
  ]) {
    const edited = { ...live, ...patch }
    assert.equal(automaticDelivery(prior, goal, [edited], journal), undefined)
    assert.deepEqual(reconcileAdmissions([live], [edited], [receipt]), {
      phase: 'ready',
      accepted: [last.job],
    })
  }
  for (const step of goal.steps.slice(-4)) {
    assert.equal(
      automaticDelivery(prior, goal, [], {
        ...journal,
        events: (id) => (id === step.job ? ['{"type":"turn.completed"}'] : journal.events(id)),
      }),
      undefined,
    )
    assert.equal(
      automaticDelivery(prior, goal, [], {
        ...journal,
        find: (id) =>
          id === step.job ? { ...journal.find(id), access: 'workspace-write' } : journal.find(id),
      }),
      undefined,
    )
  }
  // Fail the checkpoint after inserting a receipt in an isolated snapshot.
  // Neither half of the transition may escape a failed SQLite transaction.
  const copy = join(dir, 'rollback.sqlite')
  const snapshot = new DatabaseSync(file)
  try {
    snapshot.prepare('VACUUM INTO ?').run(copy)
  } finally {
    snapshot.close()
  }
  const injected = new DatabaseSync(copy)
  injected.exec('DELETE FROM session_admissions')
  injected.prepare('UPDATE goals SET body=?').run(JSON.stringify(prior))
  injected.exec(
    "CREATE TRIGGER fail_review BEFORE UPDATE ON goals BEGIN SELECT RAISE(ABORT,'checkpoint unavailable'); END",
  )
  const store = openStore(dir, copy)
  try {
    assert.throws(
      () => store.saveGoal(goal),
      (e: Error) => String(e.cause).includes('checkpoint unavailable'),
    )
    assert.equal(store.goals()[0].status, 'running')
    assert.equal(store.snapshot().tasks?.length ?? 0, 0)
    injected.exec('DROP TRIGGER fail_review')
    store.saveGoal(goal)
    assert.equal(store.snapshot().tasks?.[0].decision, 'Approved')
  } finally {
    store.close()
    injected.close()
  }
  service.close()
  service = await start()
  const state = () => post('state', {})
  async function save(row: unknown) {
    const revision = JSON.parse((await state()).headers.get('X-Factory-Revisions')!).tasks
    await post(
      'state',
      { key: 'tasks', value: [row] },
      { 'X-Factory-Revision': revision ?? 'missing' },
    )
  }
  await save(live)
  assert.equal(pending().length, 1)
  assert.deepEqual((await (await state()).json()).tasks, [receipt])
  await save({ ...receipt, reviewAutomation: 'reopened', stage: 'Review', decision: undefined })
  assert.equal(pending().length, 0)
  service.close()
  service = await start()
  const [reopened] = (await (await state()).json()).tasks
  assert.equal(reopened.reviewAutomation, 'reopened')
  assert.equal(reopened.decision, undefined)
  await assert.rejects(save(receipt), /conflict/)
  assert.deepEqual((await (await state()).json()).tasks, [reopened])
  assert.equal(db.prepare('SELECT count(*) n FROM jobs').get()?.n, 11)
})
