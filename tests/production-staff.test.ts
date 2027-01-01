import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  staffProject,
  changeStaffing,
  crew,
  browserTester,
  type Specialist,
} from '../shared/production/staffing.ts'
import { openLibrary } from '../src/workspace/agentProfiles.ts'
import { chatSettings, goalOffer } from '../src/team/goalRequest.ts'
import { proposedAction, requestsSpecialists } from '../shared/production/confirmation.ts'
import { memoryRequest } from '../shared/production/learning.ts'

test('project expertise, preferences and removal inform the actual independent seats', () => {
  const agents = openLibrary().filter((a) => a.kind === 'Agents')
  const web = staffProject(agents, 'Make a responsive web app', [])
  const pilot = staffProject(
    agents,
    'Mobile app for iOS and Android. Backend prevents duplicates.',
    [],
  )
  assert.deepEqual(pilot.builders.map((b) => b.id).sort(), ['build-api', 'build-mobile'])
  const backend = staffProject(agents, 'Build an API for a SQL database', [])
  assert.equal(web.lead?.id, 'lead')
  assert.equal(backend.lead?.id, 'lead-api')
  assert.equal(web.builders[0].id, 'build')
  const rental = staffProject(
    agents,
    'Build a rental app in index.html. Charge daily for each booking. Use node --test.',
    [],
  )
  assert.equal(browserTester(rental.reviewers)?.id, 'test')
  assert.ok(rental.reviewers.some((r) => r.role === 'Reviewer'))
  assert.equal(backend.builders[0].id, 'build-api')
  assert.equal(backend.reviewers[0].id, 'review-api')
  assert.equal(staffProject(agents, 'Fix a bug', ['Python']).builders[0].id, 'build-api')
  assert.ok(crew.safeParse(web).success)
  assert.equal(
    crew.safeParse({ ...web, builders: [web.builders[0], web.builders[0]] }).success,
    false,
  )
  let roster = changeStaffing(undefined, { type: 'staff', id: 'build-api', mode: 'include' })
  assert.equal(staffProject(agents, 'web', [], roster).builders[0].id, 'build-api')
  roster = changeStaffing(roster, { type: 'staff', id: 'build-api', mode: 'exclude' })
  assert.ok(!staffProject(agents, 'API', [], roster).builders.some((a) => a.id === 'build-api'))
  assert.deepEqual(changeStaffing(roster, { type: 'staff', id: 'build-api', mode: 'auto' }), {
    included: [],
    excluded: [],
  })
})
test('no settings needed for a fresh project with a suggested check, existing policy is preserved', () => {
  const empty = { 'project-goals': '', 'design-principles': '', 'empirical-research': '' }
  assert.equal(chatSettings(empty, 'node --test')?.verify, 'node --test')
  assert.equal(chatSettings(empty, 'oops'), undefined)
  assert.equal(
    chatSettings(
      { ...empty, 'empirical-research': 'A second booking must fail gracefully.' },
      'node --test',
    )?.verify,
    'node --test',
  )
  for (const rule of [
    'Never run tests',
    'Use jest instead',
    'Don’t run anything',
    'Manual review only',
  ])
    assert.equal(chatSettings({ ...empty, 'empirical-research': rule }, 'node --test'), undefined)
  assert.equal(
    chatSettings({ ...empty, 'empirical-research': 'node --test\ncargo test' }, 'npm test'),
    undefined,
  )
})
test('clarifications, advice and mixed requests are never silent work or memory shortcuts', () => {
  const request = {
    id: 'q',
    author: 'You',
    created: 1,
    channel: 'any',
    repo: 'project',
    body: 'I want a database',
  }
  for (const body of [
    'Should I use SQL or files?',
    'Could I do that?',
    'Want me to explain that?',
    'Want me to compare options?',
  ]) {
    const answer = { ...request, author: 'Alex', parent: 'q', id: 'a', body, created: 2 }
    assert.equal(goalOffer([request, answer], new Map([[answer, request]])), undefined)
  }
  assert.equal(memoryRequest('I prefer dark mode. Can you build it?'), undefined)
})

import { checkCrew, conversationDuty, deliveryContext } from '../shared/production/routing.ts'
import { teamMembers } from '../shared/production/staffing.ts'
import { direction } from '../src/team/steering.ts'
import type { Ticket, ProductionState } from '../shared/production/contracts.ts'
test('management owns delivery, scoping and quality without taking implementation seats', () => {
  const agents = openLibrary().filter((a) => a.kind === 'Agents')
  const crew = staffProject(agents, 'Plan the mobile app for iPhone', [])
  assert.equal(crew.delivery?.jobTitle, 'Delivery manager')
  assert.equal(crew.quality?.jobTitle, 'QA manager')
  assert.equal(crew.builders[0].jobTitle, 'Mobile engineer')
  assert.deepEqual(crew.reviewers.map((r) => r.role).sort(), ['Reviewer', 'Tester'])
  assert.equal(new Set(teamMembers(crew).map((a) => a.id)).size, 7)
  const platform = staffProject(agents, 'Make our Docker deployment more reliable', [])
  assert.equal(platform.lead?.jobTitle, 'Platform engineering manager')
  assert.equal(platform.builders[0].jobTitle, 'Platform engineer')
  assert.match(conversationDuty(agents.find((a) => a.id === 'lead')!), /Never write code/)
  checkCrew(crew, agents, 'project')
  assert.throws(() =>
    checkCrew(
      crew,
      agents.filter((a) => a.id !== crew.delivery?.id),
      'project',
    ),
  )
  assert.throws(() =>
    checkCrew({ ...crew, builders: [{ ...crew.delivery!, role: 'Builder' }] }, agents, 'project'),
  )
  assert.throws(() =>
    checkCrew(
      crew,
      agents.map((a) => (a.id === crew.lead?.id ? { ...a, repo: 'private' } : a)),
      'project',
    ),
  )
})
test('directions and progress stay with the active conversation', () => {
  const ticket = {
    title: 'Current job',
    phase: 'building',
    conversational: true,
    origins: [{ kind: 'team', thread: { channel: '@lead' } }],
  } as Ticket
  for (const request of ['Also add an API', 'Actually, use Tuesday', 'Please make this accessible'])
    assert.equal(direction(request, ticket), 'steer')
  for (const text of [
    'Any updates?',
    'Can you explain this?',
    'Please deploy this',
    'Add X and publish now',
    'Thanks',
  ])
    assert.equal(direction(text, ticket), undefined)
  assert.equal(direction('stop', ticket), 'stop')
  assert.equal(direction('Could we also add a summary?', ticket), 'ask')
  assert.equal(direction('Fix the login too', ticket), 'ask')
  assert.equal(
    direction('Change the total', {
      ...ticket,
      phase: 'queued',
      approval: { commit: 'a', branch: 'b' },
    }),
    'revise',
  )
  const state = { tickets: [ticket] } as ProductionState
  assert.match(deliveryContext(state, '@lead'), /Current job/)
  assert.equal(deliveryContext(state, 'general'), '')
})

test('interactive checking prefers a browser specialist, then another tester, then a reviewer', () => {
  const accessibility: Specialist = {
    id: 'r',
    name: 'Ari',
    role: 'Reviewer',
    expertise: ['Accessibility'],
  }
  const tester: Specialist = { id: 't', name: 'Pat', role: 'Tester', expertise: ['Regression'] }
  const web: Specialist = { id: 'w', name: 'Sol', role: 'Tester', expertise: ['Playwright'] }
  assert.equal(browserTester([accessibility, web]), web)
  assert.equal(browserTester([tester, web]), web)
  assert.equal(browserTester([accessibility, tester]), tester)
  assert.equal(browserTester([accessibility]), accessibility)
  assert.equal(browserTester([]), undefined)
})

test('a first launch shares one generated roster across windows but not projects', () => {
  const roster = openLibrary(undefined, 'workspace/main')
  assert.deepEqual(openLibrary(undefined, 'workspace/main'), roster)
  assert.notDeepEqual(openLibrary(undefined, 'workspace/branch'), roster)
  assert.equal(openLibrary(roster, 'another workspace'), roster)
})
test('a ticket owner gets the first engineering seat without displacing a preferred tester', () => {
  const agents = openLibrary()
  const preferred = staffProject(agents, 'Build a website', []).reviewers.find(
    (a) => a.role === 'Tester',
  )!
  const staff = { included: ['build-mobile', preferred.id], excluded: [] }
  const team = staffProject(agents, 'Build the backend API', [], staff, undefined, 'build')
  assert.deepEqual(
    team.builders.map((a) => a.id),
    ['build', 'build-mobile'],
  )
  assert.ok(team.reviewers.some((a) => a.id === preferred.id))
})
test('admission uses the same project and global skill overrides as planning', () => {
  const agents = openLibrary()
  const lesson = {
    id: '1',
    agent: 'build-api',
    scope: 'global',
    name: 'SQLite',
    guide: 'Verify restart.',
    source: 'agent',
  } as const
  const local = { ...lesson, id: '2', scope: 'project', guide: 'Use WAL in tests.' } as const
  const skills = [lesson, local]
  const team = staffProject(agents, 'Backend API', [], undefined, skills)
  assert.equal(team.builders[0].id, lesson.agent)
  checkCrew(team, agents, 'project', skills)
  assert.throws(() => checkCrew(team, agents, 'project', [lesson]), /assignment changed/)
  team.builders[0].practices = ['Forged training']
  assert.throws(() => checkCrew(team, agents, 'project', skills), /assignment changed/)
})

test('staffing in a channel cannot produce a second software proposal, even when paraphrased', () => {
  for (const body of [
    'Add more agents',
    'Pull in more specialists',
    'actually hire more agents that are better suited for this kind of tasking',
    'Could you hire more agents for the current goal?',
  ]) {
    const request = {
      id: 'q',
      author: 'You',
      created: 1,
      channel: 'general',
      repo: 'project',
      body,
    }
    const answer = {
      ...request,
      author: 'Lead',
      parent: 'q',
      id: 'a',
      created: 2,
      body: 'Want me to build the modal redesign now?',
    }
    assert.ok(requestsSpecialists(body))
    assert.equal(proposedAction('Want me to ' + body.replace(/\?$/, '') + '?'), undefined)
    assert.equal(goalOffer([request, answer], new Map([[answer, request]])), undefined)
  }
  assert.equal(requestsSpecialists('Add more agents to the onboarding illustration'), false)
  assert.equal(requestsSpecialists('Hire more agents and deploy'), false)
})
