import assert from 'node:assert/strict'
import test from 'node:test'
import { openStore } from '../server/storage.ts'
import { intervals, localMinute, nextOccurrence, resumeTime } from '../shared/schedule.ts'
import { recordItem } from '../shared/contracts.ts'
import {
  importReference,
  matchingReference,
  playbookFromSession,
  relatedSessions,
} from '../src/workspace/resourceTools.ts'
import type { Task } from '../src/tasks/types.ts'

const task: Task = {
  id: 1,
  automation: { id: 'daily', trigger: 'manual' },
  title: 'Audit styles',
  repo: 'web',
  branch: 'main',
  agent: 'Codex',
  profile: 'Reviewer',
  source: 'Codex',
  stage: 'Review',
  seconds: 30,
  entries: [{ kind: 'tool', text: 'private tool output' }],
  instructions: 'Review themes',
  plan: [{ step: 'Check contrast', status: 'completed' }],
  acceptance: [{ text: 'Supports dark mode', done: false }],
  playbook: 'audit',
  references: ['theme'],
}

test('create an editable playbook from task instructions, steps and acceptance criteria only', () => {
  const reviewer = recordItem.parse({
    id: 'review',
    kind: 'Agents',
    name: 'Reviewer',
    body: 'Verify',
  })
  const draft = playbookFromSession(task, [reviewer])
  assert.equal(draft.profile, 'Reviewer')
  assert.equal(draft.name, task.title)
  assert.equal(
    draft.body,
    'Review themes\n\nSteps\n1. Check contrast\n\nAcceptance criteria\n- Supports dark mode',
  )
  assert.equal(playbookFromSession({ ...task, instructions: '' }, []).profile, 'Builder')
  assert.equal(
    playbookFromSession({ ...task, instructions: '', plan: [], acceptance: [] }, []).body,
    task.title,
  )
})

test('each resource shows matching activity without mixing project references or transcript imports', () => {
  const other = { ...task, id: 2, repo: 'api', createdAt: 30 }
  const runs: Task[] = [task, other, { ...task, id: 3, source: 'Transcript' }]
  const role = recordItem.parse({ id: 'review', kind: 'Agents', name: 'Reviewer', body: 'Review' })
  const auto = recordItem.parse({
    id: 'daily',
    kind: 'Automations',
    name: task.title,
    repo: task.repo,
    body: 'audit',
  })
  assert.deepEqual(relatedSessions(role, runs), [other, task])
  assert.deepEqual(relatedSessions(auto, runs), [task])
  assert.deepEqual(relatedSessions({ ...auto, name: 'Other' }, runs), [task])
  assert.deepEqual(relatedSessions({ ...auto, kind: 'Playbooks', id: 'audit' }, runs), [task])
  assert.deepEqual(relatedSessions({ ...auto, kind: 'Knowledge', id: 'theme' }, runs), [task])
})

test('local Markdown import is bounded, preserves the source and detects duplicates across line endings', async () => {
  const source = '# Getting started\r\n\r\nUse pnpm\r\n'
  const imported = await importReference(new File([source], 'readme.md'))
  assert.equal(imported.name, 'Getting started')
  assert.equal(imported.body, source)
  const existing = recordItem.parse({ ...imported, kind: 'Knowledge', id: 'prior' })
  assert.equal(matchingReference([existing], existing), undefined)
  assert.equal(
    matchingReference([existing], {
      ...existing,
      id: 'next',
      body: '# Getting started\n\nUse pnpm',
    }),
    existing,
  )
  assert.equal((await importReference(new File(['A'], 'Setup notes.txt'))).name, 'Setup notes')
  await assert.rejects(importReference(new File(['A'], 'docs.pdf')), /Markdown/)
  await assert.rejects(importReference(new File(['x'.repeat(50000)], 'long.md')), /48 KB/)
  await assert.rejects(importReference(new File(['\0'], 'binary.md')), /UTF-8/)
  await assert.rejects(importReference(new File(['   '], 'blank.md')), /empty/)
})

test('missed schedules coalesce in SQLite without shifting the next planned minute', () => {
  const anchor = new Date(2030, 0, 14, 8, 45).getTime()
  assert.equal(localMinute(anchor), '2030-01-14T08:45')
  assert.equal(nextOccurrence(anchor, 'Weekly', anchor - 100), anchor + intervals.Weekly)
  const db = openStore('.', ':memory:')
  try {
    const book = recordItem.parse({ id: 'audit', kind: 'Playbooks', name: 'Audit', body: 'Review' })
    const auto = recordItem.parse({
      id: 'daily',
      kind: 'Automations',
      name: 'Audit styles',
      repo: 'web',
      body: 'audit',
      enabled: true,
      next: anchor,
      cadence: 'Daily',
    })
    db.save({ key: 'library', value: [book, auto] })
    db.tick(anchor + intervals.Daily * 3 + 2300)
    const records = recordItem.array().parse(db.snapshot().library)
    assert.equal(records[1].next, anchor + intervals.Daily * 4)
    assert.equal(db.tickets().length, 1)
    const skip = nextOccurrence(records[1].next!, 'Daily', anchor + intervals.Daily * 3 + 5000)
    db.save({ key: 'library', value: [book, { ...auto, next: skip }] })
    db.tick(anchor + intervals.Daily * 4 + 600)
    assert.equal(db.tickets().length, 1)
    db.tick(skip)
    assert.equal(db.tickets().length, 2)
  } finally {
    db.close()
  }
})

test('a one-time job queues once, disables itself and resists stale schedule writes', () => {
  const db = openStore('.', ':memory:')
  try {
    const book = recordItem.parse({ id: 'audit', kind: 'Playbooks', name: 'Audit', body: 'Review' })
    const auto = recordItem.parse({
      id: 'once',
      kind: 'Automations',
      name: 'Audit styles',
      repo: 'web',
      body: 'audit',
      enabled: true,
      next: 500,
      cadence: 'Once',
    })
    db.save({ key: 'library', value: [book, auto] })
    db.tick(499)
    assert.equal(db.tickets().length, 0)
    db.tick(500)
    const saved = recordItem.array().parse(db.snapshot().library)[1]
    assert.equal(saved.enabled, false)
    assert.equal(saved.next, undefined)
    db.save({ key: 'library', value: [book, auto] })
    db.tick(500 + intervals.Weekly)
    assert.equal(db.tickets().length, 1)
    assert.equal(db.tickets()[0].createdAt, 500)
  } finally {
    db.close()
  }
})

test('resuming a paused schedule preserves future starts and the recurring phase', () => {
  const anchor = new Date(2030, 0, 14, 8, 45).getTime()
  const auto = recordItem.parse({
    id: 'paused',
    kind: 'Automations',
    name: 'Audit',
    body: 'audit',
    next: anchor,
    cadence: 'Hourly',
    enabled: false,
  })
  assert.equal(resumeTime(auto, anchor - 100), anchor)
  assert.equal(resumeTime(auto, anchor + 2000), anchor + intervals.Hourly)
  assert.equal(
    resumeTime(auto, anchor + intervals.Hourly * 2 + 1234),
    anchor + intervals.Hourly * 3,
  )
})
