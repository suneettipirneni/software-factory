import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../server/storage.ts'
test('SQLite restart preserves saved state, orders job events and flags interrupted work', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'factory-test-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'test.sqlite')
  let db = openStore('.', file)
  db.save({ key: 'projects', value: ['new/project'] })
  db.start('unfinished', 'read-only')
  db.append('unfinished', 0, 'first', 'thread', 'running')
  assert.throws(() => openStore('.', file), /another Factory service/)
  assert.equal(db.find('unfinished')?.outcome, 'running')
  db.start('finished', 'workspace-write')
  db.append('finished', 0, 'start', 'thread2', 'running')
  db.append('finished', 1, 'end', 'thread2', 'completed')
  db.close()
  db = openStore('.', file)
  try {
    const rows = db.recover()
    assert.deepEqual(db.snapshot().projects, ['new/project'])
    assert.equal(rows.find((j) => j.id === 'unfinished')?.outcome, 'interrupted')
    assert.equal(rows.find((j) => j.id === 'finished')?.outcome, 'completed')
    assert.deepEqual(db.events('finished'), ['start', 'end'])
  } finally {
    db.close()
  }
})
