import { directory } from '../server/codex/people.ts'
import type { RecordItem } from '../shared/contracts.ts'
import type { ProductionState } from '../shared/production/contracts.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profileInfo } from '../shared/profileInfo.ts'
import { specialistProfiles } from '../src/workspace/specialistProfiles.ts'
import { workConversation } from '../server/production/activity.ts'
import type { Ticket } from '../shared/production/contracts.ts'
test('each specialist has a distinct public introduction and never exposes instructions', () => {
  const intros = specialistProfiles.map((person) =>
    profileInfo({ ...person, name: 'Uma' }, ['Keyboard QA', 'Keyboard QA']),
  )
  assert.equal(new Set(intros.map((p) => p.description)).size, intros.length)
  for (const info of intros) {
    assert.equal(info.expertise.filter((x) => x === 'Keyboard QA').length, 1)
    assert.equal('body' in info, false)
  }
})
test('worker can ask for a roster then one public bio without reading another assignment or private guidance', () => {
  const builder = { id: 'a', name: 'Ben', role: 'Builder' as const, expertise: [] }
  const other = {
    id: 'b',
    name: 'Yara',
    role: 'Builder' as const,
    expertise: ['Figma'],
    jobTitle: 'Product designer',
    practices: ['PRIVATE'],
  }
  const ticket = {
    id: 't',
    phase: 'building',
    conversational: true,
    worklog: [],
    crew: { builders: [builder, other], reviewers: [] },
  } as unknown as Ticket
  const stop = new AbortController()
  const chat = workConversation(ticket, stop.signal, 'Build', builder)!.chat!
  assert.deepEqual(chat('1', { about: '' }), {
    people: [{ name: 'Yara', title: 'Product designer' }],
  })
  const bio = JSON.stringify(chat('2', { about: 'Yara' }))
  assert.match(bio, /Figma/)
  assert.doesNotMatch(bio, /PRIVATE/)
  assert.deepEqual(chat('3', { about: 'unknown' }), { people: [] })
  stop.abort()
  assert.deepEqual(chat('4', { about: 'Yara' }), { unavailable: true })
})

test('the roster is lazy and shared profile detail includes public work only', () => {
  const agents = Array.from({ length: 14 }, (_, i) => ({
    id: 'p' + i,
    name: 'Ari',
    role: 'Tester',
    expertise: ['Mobile'],
    body: 'PRIVATE',
  })) as RecordItem[]
  const state = {
    tickets: [
      {
        id: 'id',
        title: 'Restore drafts',
        phase: 'building',
        turn: { agents: ['p0'] },
        drafts: { patch: 'PRIVATE' },
        worklog: [
          { kind: 'finding', agent: 'p0', text: 'Found a missing receipt', at: 1, stage: 'QA' },
          { kind: 'action', agent: 'p0', text: 'PRIVATE' },
        ],
      },
    ],
  } as unknown as ProductionState
  let reads = 0
  const skills = () => {
    reads++
    return undefined
  }
  const list = directory({ name: 'Ari' }, agents, state, skills)
  assert.ok('people' in list)
  assert.equal(list.people.length, 12)
  assert.equal(list.next, 12)
  const page = directory({ offset: 12 }, agents, state, skills)
  assert.ok('people' in page)
  assert.equal(page.people.length, 2)
  assert.equal(reads, 0)
  const detail = directory({ id: 'p0' }, agents, state, skills)
  assert.equal(reads, 1)
  assert.ok('people' in detail)
  assert.equal(detail.people[0].working, true)
  assert.match(JSON.stringify(detail), /Found a missing receipt/)
  assert.doesNotMatch(JSON.stringify([list, detail]), /PRIVATE/)
  assert.deepEqual(directory({ id: 'p0', edit: true }, agents, state, skills), {
    unavailable: true,
  })
})
