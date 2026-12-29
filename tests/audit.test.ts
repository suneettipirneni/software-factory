import test from 'node:test'
import assert from 'node:assert/strict'
import { checkResults, githubRequest } from '../server/github.ts'
import { relationships } from '../src/workspace/lineage.ts'
import type { Task } from '../src/tasks/types.ts'

test('PR checks distinguish legacy contexts, incomplete runs and failed conclusions', () => {
  assert.deepEqual(
    checkResults({
      statusCheckRollup: [
        { name: 'unit', status: 'COMPLETED', conclusion: 'FAILURE' },
        { context: 'external', state: 'SUCCESS' },
        { name: 'browser', status: 'IN_PROGRESS', conclusion: '' },
      ],
    }),
    [
      { name: 'unit', state: 'FAILURE', result: 'failed' },
      { name: 'external', state: 'SUCCESS', result: 'passed' },
      { name: 'browser', state: 'IN_PROGRESS', result: 'other' },
    ],
  )
  assert.deepEqual(checkResults({ statusCheckRollup: null }), [])
  assert.equal(githubRequest.safeParse({ repo: 'acme/web', pull: 5, checks: 6 }).success, false)
  assert.equal(githubRequest.safeParse({ repo: 'acme/web', checks: -1 }).success, false)
})
test('lineage deduplicates links and paths, handles missing IDs and excludes archived edits', () => {
  const base: Task = {
    id: 1,
    title: 'Plan',
    branch: 'main',
    repo: 'acme/web',
    stage: 'Review',
    agent: 'Codex',
    source: 'Codex',
    seconds: 5,
    entries: [
      { kind: 'diff', text: 'a.ts' },
      { kind: 'diff', text: 'a.ts' },
    ],
  }
  const graph = relationships([
    base,
    { ...base, id: 2, parent: 1, requires: [1, 2, 8] },
    { ...base, id: 3, replaces: 2, stage: 'Done' },
  ])
  assert.deepEqual(
    graph.lanes.map((row) => row.map((t) => t.id)),
    [[1], [2], [3]],
  )
  assert.deepEqual([...graph.edges.get(2)!], [1])
  assert.deepEqual(
    graph.overlaps[0][1].map((t) => t.id),
    [1, 2],
  )
  assert.equal(
    relationships([
      { ...base, parent: 2 },
      { ...base, id: 2, parent: 1 },
    ]).lanes.flat().length,
    2,
  )
})
