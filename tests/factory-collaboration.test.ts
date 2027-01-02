import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { teamDirectory, openTeamSpace } from '../server/production/teamSpace.ts'
import { workConversation } from '../server/production/activity.ts'
import { scratchEnvironment } from '../server/production/scratchEnvironment.ts'
import type { Ticket } from '../shared/production/contracts.ts'
import type { Specialist } from '../shared/production/staffing.ts'

const engineer = (name: string): Specialist => ({ id: name, name, role: 'Builder', expertise: [] })
function group() {
  const a = engineer('Ana'),
    b = engineer('Bo'),
    c = engineer('Dee')
  const item = {
    id: 'one',
    phase: 'building',
    startRevision: 7,
    conversational: true,
    crew: { builders: [a, b], reviewers: [c] },
  } as Ticket
  const stop = new AbortController()
  function client(actor: Specialist, save?: () => void) {
    return workConversation(item, stop.signal, 'Build', actor, false, undefined, undefined, save)
  }
  return { a, b, c, item, stop, client }
}
test('teammates reconcile only the conflicting shared note, with safe receipt replay', () => {
  const { a, b, c, client, item, stop } = group()
  let saves = 0
  const ana = client(a, () => {
      saves++
    })!,
    bo = client(b)!,
    key = { document: 'Bookings' }
  assert.deepEqual(ana.chat!('read', key), { document: { name: 'Bookings', revision: 0 } })
  const change = { ...key, message: 'One slot per person', revision: 0 }
  const saved = ana.chat!('first', change)
  assert.deepEqual(saved, {
    sent: true,
    document: { name: 'Bookings', revision: 1, by: 'Ana', text: 'One slot per person' },
  })
  assert.equal(bo.notify!(), 'general')
  assert.deepEqual(bo.chat!('concurrent', { ...change, message: 'Cancel frees a slot.' }), {
    ...saved,
    sent: false,
    conflict: true,
  })
  const unrelated = bo.chat!('other', {
    document: 'Pricing',
    revision: 0,
    message: 'Members receive a discount.',
  })
  assert.ok('sent' in unrelated && unrelated.sent)
  const merged = bo.chat!('merged', {
    ...key,
    revision: 1,
    message: 'One slot per person\nCancel frees a slot.',
  })
  assert.deepEqual(merged, {
    sent: true,
    document: {
      name: 'Bookings',
      revision: 2,
      by: 'Bo',
      text: 'One slot per person\nCancel frees a slot.',
    },
  })
  assert.equal(ana.chat!('first', change), saved)
  assert.equal(ana.chat!('first', { message: 'This replay cannot post a duplicate.' }), saved)
  assert.equal(saves, 1)
  assert.equal(item.sharedNotes?.length, 2)
  assert.equal(item.sharedNotes?.[0].revision, 2)
  assert.equal(client(c)?.chat, undefined)
  assert.doesNotMatch(client(c)?.prompt ?? '', /Bookings/)
  assert.match(client(a)!.prompt, /Bookings/)
  item.startRevision!++
  assert.deepEqual(ana.chat!('late', key), { unavailable: true })
  stop.abort()
  assert.deepEqual(bo.chat!('old', key), { unavailable: true })
  assert.equal(group().item.sharedNotes, undefined)
})
test('shared handoffs reject private text, stale changes and save errors without phantom updates', () => {
  const { a, client, item } = group()
  const chat = client(a, () => {
    throw Error('offline')
  })!.chat!
  for (const message of [
    'api_key=sk-123456789',
    '/Users/user/private',
    'testing',
    '',
    'x'.repeat(500),
  ])
    assert.deepEqual('sent' in chat(message, { document: 'Issue', message, revision: 0 }), true)
  assert.equal(item.sharedNotes, undefined)
  assert.deepEqual(item.worklog, [])
})
test('worker caches use the disposable directory without changing the host login or source', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'factory-tool-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const paths = scratchEnvironment(root)
  assert.equal(paths.XDG_RUNTIME_DIR, root)
  assert.equal(paths.pnpm_config_store_dir, join(root, 'cache', 'pnpm-store'))
  assert.equal(paths.HOME, undefined)
  assert.equal(paths.PATH, undefined)
  for (const [key, path] of Object.entries(paths))
    if (key !== 'GIT_OPTIONAL_LOCKS')
      assert.ok(path === root || path.startsWith(root + '/') || path.startsWith(root + '\\'))
  const file = join(root, 'entry.cjs')
  writeFileSync(file, 'module.exports=42')
  const env = { ...process.env, ...paths }
  const run = (code: string) =>
    execFileSync(process.execPath, ['-e', code], { env, cwd: root, encoding: 'utf8' }).trim()
  assert.equal(run("console.log(require('./entry.cjs'))"), '42')
  assert.ok(existsSync(paths.NODE_COMPILE_CACHE))
  assert.equal(readFileSync(file, 'utf8'), 'module.exports=42')
})

test('concurrent teams have disjoint temporary folders that expire independently', async (t) => {
  const [first, second] = await Promise.all([openTeamSpace(), openTeamSpace()])
  t.after(() => Promise.all([first.close(), second.close()]).then(() => {}))
  const root = teamDirectory(first)
  assert.notEqual(root, teamDirectory(second))
  writeFileSync(join(root, 'note.txt'), 'Example')
  assert.equal(existsSync(join(teamDirectory(second), 'note.txt')), false)
  await first.close()
  assert.equal(existsSync(root), false)
  assert.throws(() => teamDirectory(first), /closed/)
  assert.throws(() => teamDirectory({ ...second }), /closed/)
  assert.ok(existsSync(teamDirectory(second)))
})
