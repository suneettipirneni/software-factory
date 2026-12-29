import assert from 'node:assert/strict'
import test from 'node:test'
import { accept, completion, menu, richItems } from '../src/team/completions.ts'

const catalog = {
  profiles: ['Reviewer', 'Research Lead'],
  channels: ['general', 'engineering'],
  locations: ['src/app.ts#L5'],
}
const query = completion('Ask @re now', 7, catalog)!
const open = menu({ phase: 'closed' }, { type: 'observe', query })
test('keyboard suggestions cycle, insert once, and preserve neighboring text', () => {
  assert.deepEqual(query.items, ['@Reviewer', '@Research Lead'])
  assert.deepEqual(menu(open, { type: 'move', step: -1 }), { ...open, index: 1 })
  assert.deepEqual(accept(open, query, '@Research Lead'), {
    body: 'Ask @Research Lead now',
    start: 19,
    end: 19,
  })
  assert.equal(completion('mail@example', 12, catalog), undefined)
  assert.equal(completion('#engineering', 3, catalog), undefined)
  assert.deepEqual(completion('#en', 3, catalog)?.items, ['#engineering'])
})
test('stale items, edited queries, moved cursors and dismissed menus reject selection', () => {
  const hidden = menu(open, { type: 'dismiss' })
  assert.equal(menu(hidden, { type: 'observe', query }), hidden)
  assert.equal(accept(hidden, query, '@Reviewer'), undefined)
  assert.equal(accept(open, query, '@Other'), undefined)
  for (const current of [
    undefined,
    completion('@Re', 3, catalog),
    completion('Ask @re now', 6, catalog),
    completion(query.body, 7, { ...catalog, profiles: ['Reviewer'] }),
  ])
    assert.equal(accept(open, current, '@Reviewer'), undefined)
  assert.equal(
    menu(hidden, { type: 'observe', query: completion('#', 1, catalog) }).phase,
    'choosing',
  )
  assert.equal(menu(open, { type: 'close' }).phase, 'closed')
})
test('only known profiles, local channels and attached locations receive rich styling', () => {
  const body = '@Research Lead #general "src/app.ts#L5" @Reviewer2 #other'
  assert.deepEqual(
    richItems(body, catalog).map(({ start, end }) => body.slice(start, end)),
    ['@Research Lead', '#general', '"src/app.ts#L5"'],
  )
})
