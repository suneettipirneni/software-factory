import assert from 'node:assert/strict'
import test from 'node:test'
import type { RecordItem, TeamPost } from '../shared/contracts.ts'
import type { Pipeline } from '../shared/pipelines.ts'
import type { Task } from '../src/tasks/types.ts'
import {
  completion,
  existingThread,
  transitionDiscussion as step,
  liveDiscussion,
  type DiscussionState,
  proposePair,
  proposeTeam,
  turnRequest,
  type Discussion,
} from '../src/team/discussion.ts'

const root: TeamPost = {
  id: 'topic',
  created: 1,
  author: 'You',
  body: 'Check the release',
  repo: 'local',
  channel: 'engineering',
}
const agents: RecordItem[] = ['Lee', 'Sam', 'Jin'].map((name) => ({
  id: name.toLowerCase(),
  kind: 'Agents',
  name,
  body: 'Notes for ' + name,
  model: 'model-' + name,
  effort: 'high',
}))
const pipeline: Pipeline = {
  id: 'release',
  name: 'Release',
  steps: [
    { role: 'Lead', agent: 'lee', brief: 'Scope' },
    { role: 'Builder', agent: 'sam', brief: 'Impact' },
    { role: 'Tester', agent: 'lee', brief: 'Coverage' },
    { role: 'Reviewer', agent: 'jin', brief: 'Readiness' },
  ],
}
function discussion(budget?: number): Discussion {
  const { plan } = proposeTeam(pipeline, agents, budget)
  assert.ok(plan)
  return { ...plan, root, turns: 0 }
}

test('the saved order is frozen by ID and repeated assignments share a single turn', () => {
  const saved = structuredClone(pipeline)
  const profiles = structuredClone(agents).reverse()
  const { plan } = proposeTeam(saved, profiles, 3)
  assert.ok(plan)
  saved.steps[0].brief = 'edited'
  profiles[2].name = 'renamed'
  assert.deepEqual(
    plan.speakers.map((s) => s.agent.name),
    ['Lee', 'Sam', 'Jin'],
  )
  assert.equal(plan.limit, 3)
  const requests = plan.speakers.map((_, turns) =>
    turnRequest({ ...plan, root, turns, previous: turns ? 100 + turns - 1 : undefined }, []),
  )
  assert.deepEqual(
    requests.map((r) => [r.profileId, r.handoff?.from, r.handoff?.previous, r.handoff?.turn]),
    [
      ['lee', 'You', undefined, 1],
      ['sam', 'Lee', 100, 2],
      ['jin', 'Sam', 101, 3],
    ],
  )
  assert.match(requests[0].prompt, /Scope[\s\S]*Coverage[\s\S]*@Sam/)
  assert.doesNotMatch(requests[0].prompt, /edited|renamed|Impact/)
  assert.match(requests[1].prompt, /@Jin/)
  assert.match(requests[2].prompt, /Summarize/)
  for (const r of requests) {
    assert.equal(r.repo, root.repo)
    assert.equal(r.access, 'read-only')
    assert.equal(r.model, 'model-' + r.profile)
    assert.equal(r.effort, 'high')
    assert.equal(r.handoff?.channel, root.channel)
    assert.equal(r.handoff?.topic, root.body)
    assert.equal(r.handoff?.limit, 3)
  }
})

test('unresolved IDs, even after a shorter cutoff, and a single unique profile block launch', () => {
  const missing = agents.slice(0, 2).concat({ ...agents[2], id: 'other' })
  assert.match(proposeTeam(pipeline, missing, 2).error!, /Reviewer/)
  assert.ok(proposeTeam(undefined, agents).error)
  assert.ok(
    proposeTeam(
      pipeline,
      agents.map((a) => ({ ...a, kind: 'Knowledge' })),
    ).error,
  )
  const solo = { ...pipeline, steps: pipeline.steps.map((s) => ({ ...s, agent: 'lee' })) }
  assert.match(proposeTeam(solo, agents).error!, /at least two/)
  for (const n of [0, 1, 2.1, 4, Infinity]) assert.ok(proposeTeam(pipeline, agents, n).error)
  assert.ok(proposeTeam({ ...pipeline, steps: Array(3).fill(pipeline.steps).flat() }, agents).error)
})
test('only scoped thread replies reach the next speaker and a short budget closes before skipped members', () => {
  const d = { ...discussion(2), turns: 1, previous: 22 }
  const reply = { ...root, parent: root.id, id: 'guide', body: 'Focus on regressions' }
  const history = existingThread(
    root,
    [
      root,
      reply,
      ...[
        { repo: 'elsewhere' },
        { channel: 'elsewhere' },
        { parent: 'unrelated' },
        { author: 'Factory' },
      ].map((p) => ({ ...reply, ...p, body: 'foreign' })),
    ],
    root.repo,
    root.channel,
  )!.context
  const prompt = turnRequest({ ...d, history }, [{ ...reply, body: 'foreign' }]).prompt
  assert.match(prompt, /Focus on regressions/)
  assert.match(prompt, /Turn 2 of 2/)
  assert.doesNotMatch(prompt, /foreign|Jin/)
  assert.throws(() => turnRequest({ ...d, turns: 2 }, []))
})
test('manual pairs keep alternating for two, four or six turns', () => {
  for (const limit of ['2', '4', '6']) {
    const { plan } = proposePair(agents, 'Sam', 'Lee', limit)
    assert.ok(plan)
    for (let turns = 0; turns < Number(limit); turns++) {
      const req = turnRequest({ ...plan, turns, root, previous: turns || undefined }, [])
      assert.equal(req.profile, turns % 2 ? 'Lee' : 'Sam')
      assert.equal(req.handoff?.from, !turns ? 'You' : turns % 2 ? 'Sam' : 'Lee')
    }
  }
  assert.ok(proposePair(agents, 'Sam', 'Sam', '2').error)
  assert.ok(proposePair(agents, 'Sam', 'Lee', '8').error)
})

test('only a fresh successful completion may advance, never a late, interrupted or recovered task', () => {
  const d = { ...discussion(3), current: 22 }
  const task: Task = {
    id: 22,
    title: 'turn',
    source: 'Codex',
    agent: 'Codex',
    repo: root.repo,
    branch: 'main',
    stage: 'Done',
    seconds: 1,
    outcome: 'completed',
    base: 1,
    entries: [
      { kind: 'assistant', text: 'old' },
      { kind: 'assistant', text: 'answer' },
    ],
  }
  assert.equal(completion(d, task), 'continue')
  assert.equal(completion({ ...d, turns: 2 }, task), 'finished')
  for (const outcome of ['failed', 'interrupted', 'stopped'] as const)
    assert.equal(completion(d, { ...task, outcome }), 'stop')
  assert.equal(completion(d, { ...task, base: 2 }), 'stop')
  assert.equal(
    completion(d, { ...task, base: 0, entries: [{ kind: 'assistant', text: '  ' }] }),
    'stop',
  )
  assert.equal(completion({ ...d, canceled: true }, task), 'stop')
  assert.throws(() => turnRequest({ ...discussion(), canceled: true }, []))
  assert.throws(() => turnRequest(d, []))
  assert.equal(completion(undefined, task), undefined)
  assert.equal(completion({ ...d, job: 'original' }, { ...task, job: 'manual-resume' }), 'replaced')
  for (const patch of [{ id: 23 }, { following: true }, { repo: 'another' }])
    assert.equal(completion(d, { ...task, ...patch }), undefined)
})

const idle: DiscussionState = { phase: 'idle' }
const start = { type: 'start', root, plan: proposeTeam(pipeline, agents, 2).plan! } as const
const cancel = { type: 'cancel', root } as const
const answer: Task = {
  id: 1,
  job: 'job-one',
  repo: root.repo,
  title: 'turn',
  branch: 'main',
  stage: 'Done',
  source: 'Codex',
  agent: 'Codex',
  seconds: 1,
  following: false,
  outcome: 'completed',
  entries: [{ kind: 'assistant', text: 'Evidence' }],
}
function begin() {
  const starting = step(idle, start)
  assert.ok(starting.phase === 'starting')
  return starting
}

test('only the current turn advances, even when admissions or task notifications repeat', () => {
  const starting = begin()
  const { turn } = starting
  assert.equal(step(starting, start), starting)
  const admitted = { type: 'admitted', turn, task: answer } as const
  const running = step(starting, admitted)
  assert.equal(running.phase, 'running')
  assert.equal(step(running, admitted), running)
  assert.equal(step(running, { type: 'rejected', turn, message: 'late' }), running)
  const observed = { type: 'observed', turn, task: answer } as const
  assert.equal(step(idle, observed), idle)
  assert.equal(step(starting, observed), starting)
  for (const patch of [{ id: 3 }, { repo: 'other' }, { following: true }]) {
    assert.equal(step(running, { ...observed, task: { ...answer, ...patch } }), running)
  }
  const next = step(running, observed)
  assert.ok(next.phase === 'starting')
  assert.equal(next.turn.turns, 1)
  assert.equal(next.turn.previous, 1)
  assert.equal(step(next, observed), next)
  assert.equal(step(next, admitted), next)
  const task = { ...answer, id: 2, job: 'job-two' }
  const last = step(next, { type: 'admitted', turn: next.turn, task })
  assert.equal(step(last, observed), last)
  const done = step(last, { type: 'observed', turn: next.turn, task })
  assert.equal(done.phase, 'finished')
  assert.equal(liveDiscussion(done), undefined)
  assert.equal(step(done, observed), done)
  assert.equal(step(done, cancel), done)
})

test('cancellation before admission and a failed interrupt cannot authorize a follow-up', () => {
  const starting = begin()
  const { turn } = starting
  const pending = step(starting, cancel)
  assert.equal(pending.phase, 'canceling-start')
  assert.equal(liveDiscussion(pending)?.canceled, true)
  assert.equal(step(pending, { type: 'rejected', turn, message: 'not available' }).phase, 'stopped')
  const admitted = { type: 'admitted', turn, task: answer } as const
  const stopping = step(pending, admitted)
  assert.equal(stopping.phase, 'stopping')
  assert.deepEqual(step(step(starting, admitted), cancel), stopping)
  assert.equal(step(stopping, cancel), stopping)
  const failed = step(stopping, { type: 'interrupt-failed', turn })
  assert.equal(failed.phase, 'interrupt-failed')
  assert.equal(liveDiscussion(failed)?.canceled, true)
  assert.equal(step(failed, start), failed)
  const stopped = step(failed, { type: 'observed', turn, task: answer })
  assert.equal(stopped.phase, 'stopped')
  assert.equal(step(stopped, { type: 'interrupt-failed', turn }), stopped)
})

test('bad admissions, failed turns and manual session replacement end the relay until an explicit retry', () => {
  const starting = begin()
  const { turn } = starting
  const rejected = step(starting, { type: 'rejected', turn, message: 'runner offline' })
  assert.ok(rejected.phase === 'failed')
  assert.match(rejected.message, /runner offline.*retry/)
  assert.equal(liveDiscussion(rejected), undefined)
  const retry = step(rejected, { ...start, root: { ...root, id: 'new topic' } })
  assert.equal(retry.phase, 'starting')
  assert.equal(step(retry, cancel), retry)
  const admitted = { type: 'admitted', turn, task: answer } as const
  assert.equal(step(retry, admitted), retry)
  assert.equal(step(retry, { type: 'rejected', turn, message: 'stale' }), retry)
  for (const patch of [{ job: undefined }, { repo: 'elsewhere' }]) {
    assert.equal(step(starting, { ...admitted, task: { ...answer, ...patch } }).phase, 'failed')
  }
  const running = step(starting, admitted)
  for (const patch of [
    { outcome: 'failed' as const },
    { outcome: 'interrupted' as const },
    { entries: [] },
  ]) {
    assert.equal(
      step(running, { type: 'observed', turn, task: { ...answer, ...patch } }).phase,
      'failed',
    )
  }
  const replaced = step(running, { type: 'observed', turn, task: { ...answer, job: 'other' } })
  assert.equal(replaced.phase, 'stopped')
  assert.equal(step(replaced, { type: 'observed', turn, task: answer }), replaced)
  const scoped = proposeTeam(
    { ...pipeline, repo: 'elsewhere' },
    agents.map((a) => ({ ...a, repo: 'elsewhere' })),
  ).plan!
  assert.equal(step(idle, { ...start, plan: scoped }).phase, 'failed')
})

test('discussing a saved topic requires the unambiguous current operator root and previews scoped replies', () => {
  const reply = { ...root, id: 'reply', body: 'new evidence', parent: root.id }
  const posts = [
    root,
    reply,
    { ...reply, id: 'notice', author: 'Factory' },
    { ...reply, id: 'other', repo: 'another' },
    { ...reply, id: 'other-2', channel: 'general' },
  ]
  const result = existingThread(root, posts, root.repo, root.channel)
  assert.equal(result?.context, 'You: new evidence')
  assert.equal(result?.root, root)
  for (const bad of [
    { ...root, author: 'Builder' },
    reply,
    { ...root, assignment: true },
    { ...root, body: '  ' },
    { ...root, body: 'x'.repeat(9001) },
  ]) {
    assert.equal(existingThread(bad, [bad], root.repo, root.channel), undefined)
  }
  assert.equal(existingThread(root, [root, root], root.repo, root.channel), undefined)
  assert.equal(existingThread(root, [{ ...root }], root.repo, root.channel), undefined)
  assert.equal(existingThread(root, posts, root.repo, 'general'), undefined)
  assert.equal(existingThread(root, posts, 'another', root.channel), undefined)
})
