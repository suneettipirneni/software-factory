import { buildFeed } from '../src/team/feed.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import test, { type TestContext } from 'node:test'
import { createLoops } from '../server/codex/loop.ts'
import type { Job, Request } from '../server/harness.ts'
import { openStore } from '../server/storage.ts'
import type { Goal, GoalInput } from '../shared/loops.ts'
import { freezeTeam, standard } from '../shared/pipelines.ts'

function fixture(t: TestContext) {
  const db = openStore('.', ':memory:')
  const jobs: Job[] = []
  const message = { id: 'root', author: 'Ada', body: 'Ship this', created: 1 }
  const posts = [{ ...message, repo: 'local', channel: 'engineering' }]
  const fault: { write: 'before' | 'after' | 'normal'; read: boolean } = {
    write: 'normal',
    read: false,
  }
  const store = {
    find: db.find,
    goalPosts: () => posts,
    goals() {
      if (fault.read) throw Error('unavailable')
      return db.goals()
    },
    saveGoal(goal: Goal) {
      if (fault.write === 'before') throw Error('write failed')
      db.saveGoal(goal)
      if (fault.write === 'after') throw Error('lost acknowledgement')
    },
  }
  const runner = {
    find: (id?: string) => jobs.find((job) => job.id === id),
    start(req: Request, id?: string) {
      assert.ok(id)
      db.start(id, req.access)
      const job: Job = {
        id,
        access: req.access,
        outcome: 'running',
        done: false,
        events: [],
        updates: new EventEmitter(),
        stop() {
          this.done = true
          this.outcome = 'stopped'
        },
      }
      jobs.push(job)
      return job
    },
  }
  let loop = createLoops(store, runner)
  t.after(() => {
    loop.close()
    db.close()
  })
  const input: GoalInput = {
    title: 'Ship',
    instructions: 'Fix the bug',
    repo: 'local',
    checks: ['Verify'],
    budget: 2,
    write: false,
    pipeline: freezeTeam(standard, []),
    source: {
      channel: 'engineering',
      root: 'root',
      selected: 'root',
      messages: [message],
    },
  }
  const requestId = randomUUID()
  return {
    input,
    jobs,
    posts,
    db,
    fault,
    requestId,
    start: (patch: Partial<GoalInput> = {}, id: string = requestId) =>
      loop.handle({ action: 'start', requestId: id, input: { ...input, ...patch } }),
    handle: (request: unknown) => loop.handle(request),
    restart() {
      loop.close()
      loop = createLoops(store, runner)
    },
  }
}

test('normalized retry keeps the same job across guidance, stop and later starts', (t) => {
  const w = fixture(t)
  const [goal] = w.start()
  assert.equal(goal.requestId, w.requestId)
  w.handle({ action: 'guide', id: goal.id, job: goal.steps[0].job, guidance: 'Check edge cases' })
  assert.equal(w.start({ title: ' Ship ', checks: [' Verify '] })[0], goal)
  assert.equal(w.jobs.length, 1)
  w.handle({ action: 'stop', id: goal.id })
  assert.equal(w.db.goals()[0].steps[0].outcome, 'stopped')
  const [other] = w.start({}, randomUUID())
  w.jobs[0].updates.emit('update')
  assert.equal(other.status, 'running')
  assert.equal(other.steps[0].job, w.jobs[1].id)
  assert.deepEqual(
    w.start().map((g) => g.id),
    [other.id, goal.id],
  )
  assert.equal(w.jobs.length, 2)
  assert.equal(w.db.goals().length, 2)
})

test('running goal is quarantined on restart and retry never relaunches it', (t) => {
  const w = fixture(t)
  const [goal] = w.start()
  w.posts.length = 0
  w.restart()
  const [saved] = w.start()
  assert.equal(saved.id, goal.id)
  assert.equal(saved.status, 'blocked')
  assert.throws(() => w.start({}, randomUUID()), /Team thread changed/)
  assert.equal(w.jobs.length, 1)
  assert.equal(w.db.goals().length, 1)
})

test('a retry preserves the exact pending Builder proposal across restart', (t) => {
  const w = fixture(t)
  w.input.pipeline!.steps.shift()
  w.input.reviewBuilders = true
  const [goal] = w.start()
  assert.ok(goal.proposal)
  assert.equal(w.start()[0].proposal, goal.proposal)
  w.restart()
  assert.deepEqual(w.start()[0].proposal, JSON.parse(JSON.stringify(goal.proposal)))
  assert.equal(w.jobs.length, 0)
})

test('reusing a request ID rejects changed input, including pipeline and exact Team text', (t) => {
  const w = fixture(t)
  w.start()
  w.restart()
  const pipeline = structuredClone(w.input.pipeline!)
  pipeline.steps[0].body += ' changed'
  const source = structuredClone(w.input.source!)
  source.messages[0].body += ' '
  for (const patch of [
    { pipeline },
    { source },
    { source: undefined },
    { write: true },
    { budget: 3 },
    { repo: 'other' },
    { instructions: 'changed' },
    { checks: ['different'] },
  ])
    assert.throws(() => w.start(patch), /different goal input/)
  assert.equal(w.jobs.length, 1)
  assert.equal(w.db.goals().length, 1)
})

test('lost acknowledgement requires durable confirmation and explicit resume', (t) => {
  const w = fixture(t)
  w.fault.write = 'after'
  assert.throws(() => w.start(), /lost acknowledgement/)
  const [saved] = w.db.goals()
  w.fault.write = 'normal'
  w.fault.read = true
  assert.throws(() => w.start(), /Cannot confirm/)
  assert.throws(() => w.start({}, randomUUID()), /Cannot confirm/)
  w.fault.read = false
  assert.throws(() => w.start({ write: true }), /different goal input/)
  const [goal] = w.start()
  assert.equal(goal.id, saved.id)
  assert.equal(goal.status, 'blocked')
  assert.equal(w.db.goals()[0].status, 'blocked')
  assert.equal(w.jobs.length, 0)
  w.handle({ action: 'resume', id: goal.id, guidance: '' })
  assert.equal(w.start()[0].id, saved.id)
  assert.equal(w.jobs.length, 1)
  assert.equal(w.db.goals().length, 1)
})

test('a lost acknowledgement followed by restart cannot launch a hidden goal', (t) => {
  const w = fixture(t)
  w.fault.write = 'after'
  assert.throws(() => w.start(), /lost acknowledgement/)
  w.fault.write = 'normal'
  w.restart()
  const [goal] = w.start()
  assert.equal(goal.status, 'blocked')
  assert.equal(w.db.goals().length, 1)
  assert.equal(w.jobs.length, 0)
})

test('legacy starts without IDs are independent and invalid IDs never launch', (t) => {
  const w = fixture(t)
  assert.throws(() => w.start({}, 'invalid'), /uuid/i)
  const request = { action: 'start', input: w.input }
  const [first] = w.handle(request)
  w.handle({ action: 'stop', id: first.id })
  const [second] = w.handle(request)
  assert.notEqual(first.id, second.id)
  assert.equal(w.jobs.length, 2)
})

test('an uncommitted creation can retry once after a negative durable read', (t) => {
  const w = fixture(t)
  w.fault.write = 'before'
  assert.throws(() => w.start(), /write failed/)
  assert.equal(w.db.goals().length, 0)
  w.fault.write = 'normal'
  const [goal] = w.start()
  assert.equal(w.start()[0].id, goal.id)
  assert.equal(w.jobs.length, 1)
})

test('guidance from Team requires the original saved thread and the current assignment', (t) => {
  const w = fixture(t)
  const [goal] = w.start()
  const from = { repo: 'local', channel: 'engineering', root: 'root' }
  const action = {
    action: 'guide',
    id: goal.id,
    job: goal.steps[0].job,
    guidance: 'Check discounts',
    from,
  }
  for (const mismatch of [{ repo: 'elsewhere' }, { channel: 'general' }, { root: 'other' }])
    assert.throws(() => w.handle({ ...action, from: { ...from, ...mismatch } }), /Team thread/)
  assert.throws(() => w.handle({ ...action, job: 'stale' }), /no longer active/)
  w.posts[0].body = 'Changed'
  assert.throws(() => w.handle(action))
  assert.deepEqual(goal.feedback, [])
  w.posts[0].body = 'Ship this'
  w.handle(action)
  assert.deepEqual(w.db.goals()[0].feedback, [action.guidance])
  assert.throws(() => w.handle(action), /already sent/)
  assert.equal(w.jobs.length, 1)
})

test('Team guidance and its receipt survive a lost acknowledgement without a separate Team write', (t) => {
  const w = fixture(t)
  const [goal] = w.start()
  const from = { repo: 'local', channel: 'engineering', root: 'root' }
  const action = {
    action: 'guide',
    id: goal.id,
    job: goal.steps[0].job,
    from,
    guidance: 'Check "cart.ts:8"',
    locations: ['cart.ts:8', 'unrelated.ts:6'],
  }
  const receipts = () => buildFeed('local', w.posts, [], w.db.goals()).filter((p) => p.guidance)
  w.fault.write = 'before'
  assert.throws(() => w.handle(action), /write failed/)
  assert.deepEqual(receipts(), [])
  assert.deepEqual(goal.feedback, [])
  w.fault.write = 'after'
  w.handle(action)
  w.fault.write = 'normal'
  assert.equal(receipts().length, 1)
  const [receipt] = receipts()
  assert.equal(receipt.guidance?.status, 'Queued')
  assert.equal(receipt.parent, 'root')
  assert.equal(receipt.channel, 'engineering')
  assert.deepEqual(receipt.locations, ['cart.ts:8'])
  assert.equal(w.posts.length, 1)
  assert.throws(() => w.handle(action), /already sent/)
  assert.deepEqual(buildFeed('other', w.posts, [], w.db.goals()), [])
  w.posts[0].body = 'Different thread'
  assert.deepEqual(receipts(), [])
  w.posts[0].body = 'Ship this'
  w.handle({ action: 'stop', id: goal.id })
  w.restart()
  assert.equal(receipts()[0].id, receipt.id)
  assert.equal(receipts()[0].guidance?.status, 'No next turn')
  assert.equal(w.jobs.length, 1)
})

test('no maximum is explicit, durable and cannot be substituted on replay', (t) => {
  const w = fixture(t)
  assert.throws(() => w.start({ budget: undefined }))
  assert.throws(() => w.start({ budget: 0 }))
  const [goal] = w.start({ budget: null })
  assert.match(goal.steps[0].prompt, /Cycle 1 \(no cycle limit\)/)
  w.restart()
  const [saved] = w.start({ budget: null })
  assert.equal(saved.budget, null)
  assert.equal(saved.id, goal.id)
  assert.equal(saved.status, 'blocked')
  assert.throws(() => w.start({ budget: 2 }), /different goal input/)
  assert.equal(w.jobs.length, 1)
})
