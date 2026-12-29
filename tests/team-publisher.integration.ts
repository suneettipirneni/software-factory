import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { openStore } from '../server/storage.ts'
import { supervisor } from '../server/codex/supervisor.ts'
import { codexStream } from '../src/transcript/stream.ts'
import type { Entry } from '../src/tasks/types.ts'

test(
  'Team note is journaled mid-turn, survives event replay once and remains absent in side chats',
  { timeout: 12000 },
  async (t) => {
    const db = openStore('.', ':memory:')
    const runner = supervisor('.', resolve('tests/fixtures/codex'), db)
    t.after(() => {
      runner.close()
      db.close()
    })
    const input = {
      prompt: 'Test Team publisher',
      access: 'read-only' as const,
      effort: 'medium' as const,
      origin: { repo: 'ledger', reporter: 'Reviewer', source: 53 },
    }
    const job = runner.start(input)
    while (!job.done && !job.events.some((line) => line.includes('Waiting for guidance')))
      await once(job.updates, 'update')
    assert.equal(job.done, false)
    const lines = db.events(job.id)
    const notes = lines.map((line) => JSON.parse(line)).filter((row) => row.type === 'team.update')
    assert.equal(notes.length, 1)
    assert.equal(notes[0].update.author, 'Reviewer')
    assert.equal(notes[0].update.job, job.id)
    assert.ok(!lines.join('').includes('Impostor'))
    job.stop()
    const saved = runner.find(job.id)!
    let entries: Entry[] = []
    const stream = codexStream((next) => {
      entries = next
    })
    for (const line of saved.events) stream.write(line)
    await stream.close()
    assert.deepEqual(
      entries.filter((e) => e.teamUpdate).map((e) => e.teamUpdate),
      [notes[0].update],
    )
    assert.equal(entries[0].text, 'Refund exceeds the original payment.')
    const side = runner.start({ ...input, side: true })
    while (!side.done) await once(side.updates, 'update')
    assert.equal(side.outcome, 'completed')
    assert.ok(!side.events.some((line) => line.includes('team.update')))
  },
)
