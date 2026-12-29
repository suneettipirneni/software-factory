import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../server/storage.ts'
import { task as taskSchema, type RecordItem } from '../shared/contracts.ts'
import {
  assignedAgent,
  belongsTo,
  identity,
  sessionAgent,
  taskName,
  taskRole,
  viewAgent,
} from '../src/tasks/identity.ts'
import type { Task } from '../src/tasks/types.ts'

const specialist: RecordItem = {
  id: 'qa',
  kind: 'Agents',
  name: 'Sol',
  role: 'Tester',
  body: 'Check reproducibility',
}
const queued: Task = {
  id: 101,
  title: 'Check navigation',
  repo: 'site',
  branch: 'main',
  stage: 'Queued',
  seconds: 0,
  source: 'Local',
  entries: [],
  agent: 'Codex',
  ...identity(specialist),
}
const renamed = { ...specialist, name: 'Mira' }
const replacement = { ...specialist, id: 'other' }

test('rename keeps queued work, saved filters and history attached to the specialist ID', () => {
  const roster = [replacement, renamed]
  const persisted = taskSchema.parse(queued)
  assert.equal(assignedAgent(roster, persisted), renamed)
  assert.equal(persisted.profileRole, 'Tester')
  assert.equal(sessionAgent(queued, roster), 'Mira')
  assert.equal(viewAgent({ agent: 'Sol', agentId: 'qa' }, roster), 'Mira')
  assert.equal(taskName(queued), 'Sol')
  const archived: Task = { ...queued, stage: 'Done', source: 'Codex' }
  assert.equal(belongsTo(archived, renamed), true)
  assert.equal(belongsTo(archived, replacement), false)
  assert.equal(taskRole(archived), 'Tester')
  assert.equal(taskRole({ ...archived, goalRole: 'Reviewer' }), 'Reviewer')
})

test('removed specialists cannot be confused with another agent using their name', () => {
  assert.equal(assignedAgent([replacement], queued), undefined)
  assert.equal(sessionAgent(queued, [replacement]), 'Sol (removed)')
  assert.equal(viewAgent({ agent: 'Sol', agentId: 'qa' }, [replacement]), 'Sol (removed)')
  assert.equal(belongsTo({ ...queued, source: 'Transcript' }, renamed), false)
})

test('renamed default profiles still receive historical work and demo roles', () => {
  const tester = { ...renamed, id: 'test' }
  const sample: Task = {
    ...queued,
    stage: 'Testing',
    source: 'Demo',
    profile: undefined,
    profileId: undefined,
    profileRole: undefined,
  }
  assert.equal(taskRole(sample), 'Tester')
  assert.equal(sessionAgent(sample, [tester]), 'Mira')
  assert.equal(assignedAgent([tester], { profile: 'Tester' }), tester)
  assert.equal(sessionAgent({ ...sample, profile: 'Tester', stage: 'Done' }, [tester]), 'Mira')
})

test('scheduled queue tickets survive a subsequent rename before launch', () => {
  const db = openStore('.', ':memory:')
  try {
    db.save({
      key: 'library',
      value: [
        specialist,
        { kind: 'Playbooks', id: 'repro', name: 'Reproduce', body: 'Verify', profile: 'Sol' },
        {
          kind: 'Automations',
          id: 'nightly',
          name: 'Nightly',
          body: 'repro',
          repo: 'site',
          cadence: 'Daily',
          next: 123,
          enabled: true,
        },
      ],
    })
    db.tick(125)
    const [ticket] = db.tickets()
    assert.equal(ticket.profileId, 'qa')
    assert.equal(ticket.profileRole, 'Tester')
    assert.equal(assignedAgent([replacement, renamed], ticket), renamed)
  } finally {
    db.close()
  }
})
