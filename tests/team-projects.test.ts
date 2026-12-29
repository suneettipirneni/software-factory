import test from 'node:test'
import assert from 'node:assert/strict'
import {
  freezeTeam,
  projectPipelines,
  mergeProjectPipelines,
  standard,
  pipeline,
  snapshot,
} from '../shared/pipelines.ts'
import { proposeTeam, transitionDiscussion, turnRequest } from '../src/team/discussion.ts'
import type { RecordItem } from '../shared/contracts.ts'
const alpha = { ...standard, id: 'one', name: 'Review', repo: 'alpha' }
const beta = { ...alpha, id: 'two', repo: 'beta' }
const shared = { ...standard, id: 'three', name: 'Shared' }
const all = [alpha, beta, shared]
const profiles: RecordItem[] = standard.steps.map((s) => ({
  id: s.agent,
  name: s.role,
  body: 'Shared',
  kind: 'Agents',
}))

test('legacy teams stay global, scoped snapshots round trip, saves and removals preserve hidden teams', () => {
  assert.equal(pipeline.parse(shared).repo, undefined)
  assert.equal(snapshot.parse(freezeTeam(pipeline.parse(alpha), profiles)).repo, 'alpha')
  assert.deepEqual(projectPipelines(all, 'alpha'), [alpha, shared])
  const edited = { ...alpha, name: 'Alpha review' }
  const saved = mergeProjectPipelines(all, [edited, shared], 'alpha')
  assert.deepEqual(projectPipelines(saved, 'beta'), [shared, beta])
  assert.deepEqual(mergeProjectPipelines(saved, [shared], 'alpha'), [shared, beta])
  assert.deepEqual(mergeProjectPipelines(all, [alpha], 'alpha'), [alpha, beta])
})
test('scope changes reject hidden ID collisions, foreign writes and ambiguous global names', () => {
  assert.throws(() => mergeProjectPipelines(all, [beta], 'alpha'))
  assert.throws(() => mergeProjectPipelines(all, [{ ...alpha, id: beta.id }], 'alpha'))
  assert.throws(() => mergeProjectPipelines(all, [{ ...alpha, repo: undefined }], 'alpha'))
  const global = { ...alpha, repo: undefined, name: 'Global' }
  assert.deepEqual(
    projectPipelines(mergeProjectPipelines(all, [global, shared], 'alpha'), 'beta'),
    [global, shared, beta],
  )
})
test('a shared team never resolves project-only instructions, even when the IDs match', () => {
  const privateProfiles = profiles.map((a) => ({ ...a, repo: 'alpha', body: 'private' }))
  assert.ok(proposeTeam(shared, privateProfiles).error)
  assert.ok(proposeTeam(beta, privateProfiles).error)
  assert.ok(proposeTeam(alpha, privateProfiles).plan)
  for (const team of [beta, shared])
    assert.ok(freezeTeam(team, privateProfiles).steps.every((s) => !s.body))
})
test('a private pipeline with only shared agents cannot be started or resumed under another label', () => {
  const plan = proposeTeam(alpha, profiles).plan!
  const root = {
    repo: 'beta',
    channel: 'general',
    id: 'root',
    author: 'You',
    body: 'hello',
    created: 0,
  }
  assert.equal(
    transitionDiscussion({ phase: 'idle' }, { type: 'start', root, plan }).phase,
    'failed',
  )
  assert.throws(() => turnRequest({ ...plan, root, turns: 1, previous: 4 }, []))
  assert.equal(
    transitionDiscussion(
      { phase: 'idle' },
      { type: 'start', root: { ...root, repo: 'alpha' }, plan },
    ).phase,
    'starting',
  )
})
