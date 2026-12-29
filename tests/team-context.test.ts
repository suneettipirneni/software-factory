import assert from 'node:assert/strict'
import test from 'node:test'
import { delegate, withThreadContext } from '../src/team/delegate.ts'
import type { Update } from '../src/team/feed.ts'

const root: Update = {
  id: 'root',
  repo: 'app',
  channel: 'review',
  author: 'Lead',
  created: 1,
  body: 'Original brief',
}
function reply(id: string, body = id): Update {
  return { ...root, id, parent: root.id, body, author: 'Reviewer', created: 2 }
}
const chosen = reply('chosen', 'Review this')
const other = reply('other', 'Optional background')
const rows = [root, chosen, other]

test('only explicitly checked snapshot excerpts reach the prompt', () => {
  const feed = structuredClone(rows)
  const { instructions, threadContext } = delegate(chosen, feed, rows)
  assert.deepEqual(
    threadContext.map((o) => o.id),
    ['root', 'other'],
  )
  assert.match(instructions, /Review this/)
  assert.doesNotMatch(instructions, /Original brief|Optional background/)
  feed[2].body = 'Changed after opening'
  feed.push(reply('late', 'New arrival'))
  for (const checked of [[], ['chosen', 'late', 'unknown']])
    assert.equal(withThreadContext(instructions, threadContext, checked), instructions)
  const prompt = withThreadContext(instructions, threadContext, ['late', 'other', 'other'])
  assert.equal(prompt.match(/Optional background/g)?.length, 1)
  assert.doesNotMatch(prompt, /Original brief|New arrival|Changed after opening/)
  assert.equal(
    withThreadContext(
      instructions,
      [...threadContext, { ...threadContext[1], body: 'shadow' }],
      ['other'],
    ),
    instructions,
  )
})

test('rejects duplicates before taking ten most recent eligible replies plus root', () => {
  const recent = Array.from({ length: 12 }, (_, i) => reply('r' + i))
  const feed = [root, chosen, other, ...recent, { ...other, body: 'shadow' }]
  const options = delegate(chosen, feed, [root, chosen]).threadContext
  assert.deepEqual(
    options.map((o) => o.id),
    [root.id, ...recent.slice(-10).map((p) => p.id)],
  )
  assert.deepEqual(
    delegate(root, feed, [root, chosen]).threadContext.map((o) => o.id),
    recent.slice(-10).map((p) => p.id),
  )
})

test('checks identities across channels, threads and hidden records only within the project', () => {
  for (const shadow of [
    { ...other, channel: 'elsewhere' },
    { ...other, parent: 'unrelated' },
    { ...other, body: ' ' },
    { ...other, assignment: true, task: 9 },
  ]) {
    for (const [feed, posts] of [
      [[...rows, shadow], rows],
      [rows, [...rows, shadow]],
      [rows, [root, chosen, shadow]],
    ]) {
      const options = delegate(chosen, feed, posts).threadContext
      assert.deepEqual(
        options.map((o) => o.id),
        ['root'],
      )
    }
    const mixed = [...rows, { ...shadow, repo: 'other' }]
    assert.deepEqual(
      delegate(chosen, mixed, mixed).threadContext.map((o) => o.id),
      ['root', 'other'],
    )
  }
  for (const source of [root, chosen]) {
    const shadow = { ...source, assignment: true, task: 9 }
    assert.throws(() => delegate(chosen, rows, [...rows, shadow]), /Reopen/)
  }
})

test('excludes unrelated, empty and streaming messages and accepts only a matching legacy session', () => {
  const work: NonNullable<Update['work']> = {
    id: 7,
    repo: root.repo,
    agent: 'Codex',
    source: 'Codex',
    stage: 'Review',
    title: 'Check',
    branch: 'main',
    seconds: 0,
    entries: [],
  }
  const session = { ...other, task: 7, work }
  const assignment = { ...other, task: 7, assignment: true, body: 'Assigned' }
  const feed = [
    root,
    chosen,
    session,
    { ...reply('running'), work: { ...work, following: true } },
    { ...reply('elsewhere'), channel: 'other' },
    { ...reply('foreign'), repo: 'other' },
    { ...reply('nested'), parent: other.id },
    reply('empty', '  '),
    reply(' ', 'Blank ID'),
    { ...reply('mismatched'), work: { ...work, repo: 'another' } },
  ]
  const options = (record: Update) =>
    delegate(chosen, feed, [root, chosen, record]).threadContext.map((o) => o.id)
  assert.deepEqual(options(assignment), ['root', 'other'])
  assert.deepEqual(options({ ...assignment, task: 8 }), ['root'])
  assert.deepEqual(options({ ...assignment, assignment: false }), ['root'])
})

test('multiline labels and content remain one quoted record with a Unicode-safe limit', () => {
  const message = { ...other, author: 'A\nB', body: 'One\r\n"Two"\u2028Three\u2029🪴' }
  for (const body of [message.body, 'a'.repeat(898) + '🪴', 'a'.repeat(899) + '🪴']) {
    const feed = [root, chosen, { ...message, body }]
    const { instructions, threadContext } = delegate(chosen, feed, feed)
    const output = withThreadContext(instructions, threadContext, ['other'])
    const line = output.split(/[\r\n\u2028\u2029]/).at(-1)!
    assert.deepEqual(JSON.parse(line), {
      author: message.author,
      body: body.length > 900 ? 'a'.repeat(899) : body,
      ...(body.length > 900 && { excerpt: true }),
    })
  }
})
