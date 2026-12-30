import test from 'node:test'
import assert from 'node:assert/strict'
import {
  answerFilter,
  answerPicker,
  recentAnswers,
  type AnswerPicker,
} from '../src/team/answerPicker.ts'

const question = {
  repo: 'web',
  channel: 'engineering',
  id: 'one',
  author: 'You',
  body: 'Where?',
  created: 1,
}
const answer = {
  ...question,
  id: 'first',
  parent: 'one',
  author: 'Builder',
  created: 2,
  body: 'Here',
  task: 1,
}
const last = { ...answer, id: 'next', author: 'Reviewer', created: 3, body: 'Confirmed', task: 2 }
const ids = new Map([
  ['first', 'build'],
  ['next', 'review'],
])
const rows = recentAnswers(
  'web',
  'engineering',
  new Map([
    [answer, question],
    [last, answer],
  ]),
  ids,
)
test('each speaker links to the same original question in reverse time order', () => {
  assert.deepEqual(
    rows.map((r) => [r.question, r.answer]),
    [
      [question, last],
      [question, answer],
    ],
  )
  const pairs = new Map([[answer, question]])
  assert.deepEqual(recentAnswers('other', 'engineering', pairs, ids), [])
  assert.deepEqual(recentAnswers('web', 'general', pairs, ids), [])
  assert.deepEqual(recentAnswers('web', 'engineering', pairs, new Map()), [])
  assert.deepEqual(
    recentAnswers(
      'web',
      'engineering',
      new Map([
        [answer, last],
        [last, answer],
      ]),
      ids,
    ),
    [],
  )
  assert.deepEqual(
    recentAnswers('web', 'engineering', new Map([[answer, { ...question, id: 'other' }]]), ids),
    [],
  )
})

test('new replies cannot redirect a selection and stale or dismissed choices do nothing', () => {
  const closed: AnswerPicker = { phase: 'closed' }
  const choosing = answerPicker(closed, { type: 'open', rows })
  const row = rows[1]
  const choose = { type: 'choose' as const, row, current: [...rows].reverse() }
  assert.equal(answerPicker(closed, choose), closed)
  const opened = answerPicker(choosing, choose)
  assert.deepEqual(opened, { phase: 'opening', selected: row })
  assert.equal(answerPicker(opened, choose), opened)
  assert.equal(answerPicker(choosing, { ...choose, row: { ...row } }), choosing)
  for (const current of [
    [],
    [row, row],
    [{ ...row, profile: 'other' }],
    [{ ...row, question: { ...question, repo: 'other' } }],
    [{ ...row, answer: { ...answer, body: 'edited' } }],
  ]) {
    const stale = answerPicker(choosing, { ...choose, current })
    assert.equal(stale.phase, 'stale')
    assert.equal(answerPicker(stale, choose), stale)
    assert.deepEqual(answerPicker(stale, { type: 'dismiss' }), closed)
  }
})

test('search matches speaker and message words together and never the internal receipt', () => {
  const score = (query: string) =>
    answerFilter('discussion-private-job', query, ['Ada', 'How much tax?', 'Five percent'])
  assert.equal(score('  TAX  ada FIVE '), 1)
  assert.equal(score('ada discounts'), 0)
  assert.equal(score('private-job'), 0)
})
