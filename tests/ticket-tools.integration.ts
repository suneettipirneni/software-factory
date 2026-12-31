import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { openStore } from '../server/storage.ts'
import { supervisor } from '../server/codex/supervisor.ts'
import { boardService, type BoardJournal } from '../server/board.ts'
import { boardCalls } from '../server/codex/boardTool.ts'

test(
  'project QA files a bug through the live protocol once even if the call is replayed',
  { timeout: 12000 },
  async (t) => {
    const db = openStore('.', ':memory:')
    const binary = resolve('tests/fixtures/codex')
    let journal: BoardJournal | undefined
    const service = boardService({
      cwd: '.',
      binary,
      check() {},
      catalog: async () => [],
      storage: {
        readProduction: () => undefined,
        readBoard: () => journal,
        saveBoard: (_, value) => {
          journal = value
        },
        profiles: () => [{ kind: 'Agents', id: 'qa', role: 'Tester', name: 'Jun', body: '' }],
        goalPosts: () => [],
      },
    })
    const runner = supervisor('.', binary, db, undefined, undefined, service)
    t.after(() => {
      runner.close()
      service.close()
      db.close()
    })
    for (const side of [false, true]) {
      const job = runner.start({
        access: 'read-only',
        effort: 'medium',
        side,
        prompt: 'Exercise local ticket tools',
        origin: { repo: 'local/.', reporter: 'Jun', source: 123 },
      })
      while (!job.done) await once(job.updates, 'update')
      assert.equal(job.outcome, 'completed')
      const issues = journal?.board.issues
      assert.equal(issues?.length, 1)
      assert.equal(issues?.[0].history[0].actor, 'Jun')
      assert.equal(issues?.[0].kind, 'bug')
    }
    const call = boardCalls((args) => service.agentAction('qa', args))
    const saved = call('detail', { action: { type: 'read', id: 'ISS-1' } })
    assert.match(saved.text, /Keep the booking/)
    assert.equal(call('detail', { action: { type: 'read' } }).success, false)
    assert.equal(
      call('stale', { action: { type: 'comment', id: 'ISS-1', text: 'bad' }, revision: 0 }).success,
      false,
    )
    assert.equal(journal?.board.revision, 1)
  },
)
