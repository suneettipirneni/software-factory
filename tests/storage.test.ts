import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../server/storage.ts'
import { packages } from '../src/workspace/packages.ts'
import { stateChange } from '../shared/contracts.ts'

test('missed occurrences coalesce and stale schedule writes cannot enqueue duplicates', () => {
  const db = openStore('.', ':memory:')
  const record = stateChange.parse({
    key: 'library',
    value: [
      { id: 'check', kind: 'Playbooks', name: 'Test', body: 'Test the interface' },
      {
        id: 'clock',
        kind: 'Automations',
        name: 'Daily',
        body: 'check',
        repo: 'project',
        cadence: 'Daily',
        enabled: true,
        next: 100,
      },
    ],
  })
  db.save(record)
  db.tick(99)
  assert.equal(db.tickets().length, 0)
  db.tick(500000000)
  db.save(record)
  db.tick(500000000)
  assert.equal(db.tickets().length, 1)
  assert.equal(db.tickets()[0].prompt, 'Test the interface')
  db.tick(500000000 + 86400000)
  assert.equal(db.tickets().length, 2)
  db.close()
})
test('report packages share the brief and ignore code fences', () => {
  const report = {
    id: '1',
    title: 'Report',
    repo: 'local',
    body: 'Shared\n## First\n~~~md\n## example\n~~~\n### Second\nOK',
  }
  const list = packages(report)
  assert.deepEqual(
    list.map((p) => p.title),
    ['First', 'Second'],
  )
  assert.equal(list[1].body, 'Shared\n\nOK')
  assert.deepEqual(packages({ ...report, body: 'Only one' })[0], {
    title: 'Report',
    body: 'Only one',
    selected: true,
  })
})
