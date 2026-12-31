import assert from 'node:assert/strict'
import test from 'node:test'
import { assessLead } from '../server/production/lead.ts'
import { clarificationsBefore, proposedAction } from '../shared/production/confirmation.ts'
import { parseQuestion } from '../shared/production/questions.ts'

const prompt = 'Who should approve?\n- Staff only\n- Anyone'

test('a single natural question offers two to four editable answers in order', () => {
  assert.deepEqual(parseQuestion(prompt), {
    question: 'Who should approve?',
    choices: ['Staff only', 'Anyone'],
  })
  assert.deepEqual(
    parseQuestion('Quelle équipe ?\r\n\r\n- Équipe A\r\n- B\r\n- C\r\n- 42')?.choices,
    ['Équipe A', 'B', 'C', '42'],
  )
  assert.deepEqual(parseQuestion('Which total?\n- $25\n- $50\n- €75')?.choices, [
    '$25',
    '$50',
    '€75',
  ])
  assert.equal(proposedAction(prompt), undefined)
})

test('unstructured, ambiguous, or malformed questions remain plain text', () => {
  for (const text of [
    'Who should approve?',
    'Who should approve?\n- Anyone',
    'Who should approve?\n- A\n- B\n- C\n- D\n- E',
    'Who should approve?\n- Staff only\n- STAFF   ONLY',
    'Who should approve?\n- A\n- Ａ',
    'Who should approve?\n- A\n- ',
    'Who should approve?\n- A\n- ' + 'b'.repeat(65),
    'Who should approve?\n- @Reviewer\n- Anyone',
    'Who should approve?\n- [default] A\n- B',
    'Who should approve?\n- A\n- <answer>B</answer>',
    'Want me to fix it?\n- Yes\n- No',
    'Why? Who should approve?\n- A\n- B',
    'Options\n- A\n- B',
    'Findings so far\n' + prompt,
    prompt + '\nLet me know.',
  ])
    assert.equal(parseQuestion(text), undefined, text)
})

test('Lead keeps all choices in the question for replay and stale answer checks', () => {
  const event = JSON.stringify({
    type: 'item.completed',
    item: { type: 'agent_message', text: 'QUESTION: ' + prompt },
  })
  assert.deepEqual(assessLead([event], 'node --test'), { type: 'question', message: prompt })
})

test('a selected clarification carries the verified brief, never an unverified prompt', () => {
  const first = {
    id: 'first',
    author: 'You',
    channel: '@lead',
    repo: 'example',
    created: 1,
    body: 'Add a review step to account creation.',
  }
  const question = {
    ...first,
    id: 'discussion-first-job',
    parent: first.id,
    author: 'Lead',
    task: 1,
    created: 2,
    body: prompt,
  }
  const reply = { ...first, id: 'second', created: 3, body: 'Staff only' }
  const answer = {
    ...question,
    id: 'discussion-second-job',
    parent: reply.id,
    task: 2,
    created: 4,
    body: 'Want me to add staff approval?',
  }
  const rows = [first, question, reply, answer]
  assert.deepEqual(clarificationsBefore(rows, reply, answer, new Map([[question, first]])), [
    first,
    question,
  ])
  assert.deepEqual(clarificationsBefore(rows, reply, answer, new Map()), [])
})
