import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  channelAssignment,
  goalStaffing,
  specialistTeam,
  staffingContext,
  staffingPreview,
} from '../src/team/specialistTeam.ts'
import { openLibrary, legacyLibrary } from '../src/workspace/agentProfiles.ts'
import { planTeam, planTransition, selection, startPlan } from '../src/team/projectTeam.ts'
import {
  teamMembers,
  staffProject,
  matchesExpertise,
  staffingTerms,
} from '../shared/production/staffing.ts'
import { checkCrew } from '../shared/production/routing.ts'
import { productionRequest, type ProductionState } from '../shared/production/contracts.ts'
import { dispatch } from '../server/production/operations.ts'
import { createLanding } from '../server/production/lander.ts'
import { changeLibrary } from '../src/workspace/libraryChanges.ts'

const project = 'local/checkout'
const brief = 'Build a native mobile app for iOS and Android with backend authentication.'
const revision = 4
test('matches an existing crew, replaces only priorities and keeps existing people and exclusions', () => {
  const rows = openLibrary()
  const staffing = { included: ['build-infra'], excluded: ['review-api'] }
  const plan = planTeam(rows, project, brief, { revision, staffing })
  const { crew, hires } = selection(plan)
  assert.deepEqual(hires, [])
  assert.deepEqual(crew.builders.map((b) => b.id).sort(), ['build-api', 'build-mobile'])
  assert(!plan.options.reviewer.some((row) => row.person.id === 'review-api'))
  const state: ProductionState = {
    revision,
    staffing,
    skills: { 'design-principles': '', 'project-goals': '', 'empirical-research': '' },
    tickets: [],
    trials: [],
    history: [],
    landing: createLanding(),
  }
  const action = { type: 'prioritizeTeam' as const, crew }
  assert(productionRequest.safeParse({ project, revision, action }).success)
  assert.throws(
    () =>
      dispatch(
        { ...state, staffing: { ...staffing, excluded: ['build-api'] } },
        action,
        '',
        () => '',
      ),
    /off project/,
  )
  assert.equal(
    dispatch(state, action, '', () => ''),
    undefined,
  )
  assert.deepEqual(state.staffing, {
    included: teamMembers(crew).map((p) => p.id),
    excluded: ['review-api'],
  })
  assert.deepEqual(
    staffProject(rows, 'Deploy a Docker container', [], state.staffing)
      .builders.map((p) => p.id)
      .sort(),
    ['build-api', 'build-mobile'],
  )
  assert.equal(state.tickets.length, 0)
})
test('legacy teams can add project-local specialists without copying other projects or saving the bench', () => {
  const library = legacyLibrary()
  library.push({
    ...library[0],
    id: 'foreign',
    repo: 'local/other',
    expertise: ['SwiftUI', 'backend'],
  })
  const before = structuredClone(library)
  const plan = planTeam(library, project, brief, { revision })
  assert.deepEqual(library, before)
  assert(!plan.options.first.some((c) => c.person.id === 'foreign'))
  const { crew, hires } = selection(plan)
  assert(hires.some((p) => p.jobTitle === 'Mobile engineer'))
  assert(hires.every((h) => h.repo === project && teamMembers(crew).some((p) => p.id === h.id)))
  assert.throws(() => checkCrew(crew, library, project), /changed/)
  const saved = changeLibrary(
    library,
    project,
    { action: 'hireTeam', expected: library, hires },
    Date.now(),
  )
  checkCrew(crew, saved, project)
  assert.throws(() => checkCrew(crew, saved, 'local/other'), /changed/)
  assert.equal(saved.length, library.length + hires.length)
  assert.deepEqual(selection(planTeam(saved, project, brief, { revision })).hires, [])
})
test('preview edits reject duplicate, wrong role, incomplete teams, stale results and double saves', () => {
  const library = openLibrary()
  const plan = planTeam(library, project, brief, { revision })
  const generate = { type: 'generate' as const, plan }
  assert.equal(planTransition(startPlan, generate), startPlan)
  const editing = planTransition(startPlan, { type: 'edit', brief })
  const ready = planTransition(editing, generate)
  assert.equal(ready.phase, 'preview')
  function second(id: string) {
    return planTransition(ready, { type: 'pick', duty: 'second', id })
  }
  assert.equal(second(plan.picks.first!.person.id), ready)
  assert.equal(second(plan.picks.tester!.person.id), ready)
  const adjusted = second('')
  assert(adjusted.phase === 'preview')
  assert.equal(selection(adjusted.plan).crew.builders.length, 1)
  const save = { type: 'save' as const, token: 1, context: plan.context, library }
  const empty = planTransition(adjusted, { type: 'pick', duty: 'first', id: '' })
  assert.equal(planTransition(empty, save), empty)
  assert.equal(planTransition(adjusted, { ...save, library: library.slice() }), adjusted)
  assert.equal(planTransition(adjusted, { ...save, context: 'different priorities' }), adjusted)
  assert.equal(planTransition(adjusted, { type: 'refresh', previous: plan, plan }), adjusted)
  const saving = planTransition(adjusted, save)
  assert.equal(saving.phase, 'saving')
  assert.equal(planTransition(saving, save), saving)
  assert.equal(planTransition(saving, { type: 'saved', token: 0 }), saving)
  const failed = planTransition(saving, { type: 'failed', token: 1, error: 'stale' })
  assert.equal(failed.phase, 'failed')
  assert.equal(failed.brief, brief)
  assert.equal(planTransition(failed, save), failed)
  assert.equal(planTransition(saving, { type: 'saved', token: 1 }), startPlan)
})

test('progress alone keeps a plan current, changed skills invalidate it, and manual choices survive a refresh', () => {
  const library = openLibrary()
  const data = {
    revision,
    experience: {
      preferences: [],
      stack: [],
      stacks: [],
      tools: [],
      flows: [],
      landed: 0,
      skills: [
        {
          id: 'domain',
          agent: 'build-infra',
          scope: 'project' as const,
          name: 'Oceanography',
          guide: 'Verify wave models.',
          source: 'user' as const,
        },
      ],
    },
  }
  const brief = 'Compare oceanography readings'
  const plan = planTeam(library, project, brief, data)
  assert.equal(plan.picks.first?.person.id, 'build-infra')
  const changed = planTeam(library, project, brief, { ...data, revision: revision + 1 })
  assert.equal(changed.context, plan.context)
  const edited = planTransition(
    { phase: 'preview', brief, plan },
    { type: 'pick', duty: 'second', id: '' },
  )
  assert(edited.phase === 'preview')
  const refresh = planTeam(library, project, brief, { revision: revision + 2 })
  assert.notEqual(refresh.context, plan.context)
  const updated = planTransition(edited, { type: 'refresh', previous: edited.plan, plan: refresh })
  assert(updated.phase === 'preview')
  assert(!updated.plan.picks.second)
  assert.notEqual(updated.plan.picks.first?.person.id, 'build-infra')
  const newDraft = planTransition(updated, { type: 'edit', brief: 'Something else' })
  assert.equal(
    planTransition(newDraft, { type: 'refresh', previous: updated.plan, plan }),
    newDraft,
  )
})

test('an existing team can add a desktop engineer alongside its frontend engineer', () => {
  const brief =
    'A packaged Electron desktop app with a TypeScript workspace and a React chat frontend.'
  const existing = openLibrary().filter((a) => a.id !== 'build-desktop')
  const { crew, hires } = selection(planTeam(existing, project, brief, { revision }))
  assert.deepEqual(crew.builders.map((p) => p.jobTitle).sort(), [
    'Desktop engineer',
    'Frontend engineer',
  ])
  assert.ok(hires.some((h) => h.jobTitle === 'Desktop engineer'))
  const available = selection(planTeam(openLibrary(), project, brief, { revision }))
  assert.equal(available.hires.length, 0)
  assert.ok(available.crew.builders.some((b) => b.id === 'build-desktop'))
})

test('customer journeys select complementary specialists without technical vocabulary', () => {
  const rows = openLibrary()
  const request =
    'I run a bakery and want customers to order cakes from their phones, pay by card and book a pickup time. My staff need to see which orders are paid and how many slots are left.'
  const { crew } = selection(planTeam(rows, project, request, { revision }))
  assert.deepEqual(crew.builders.map((p) => p.jobTitle).sort(), [
    'Backend engineer',
    'Frontend engineer',
  ])
  assert.ok(crew.reviewers.some((p) => p.jobTitle === 'Security reviewer'))
  assert.deepEqual(staffProject(rows, request, []).builders, crew.builders)
  for (const need of [
    'Customers can reserve a table without double booking.',
    'Let clients pay online and get refunds.',
  ]) {
    assert.ok(staffProject(rows, need, []).builders.some((p) => p.jobTitle === 'Backend engineer'))
  }
})

test('desktop and web requirements do not recruit mobile engineers for React alone', () => {
  const builders = (text: string) =>
    selection(planTeam(openLibrary(), project, text, { revision })).crew.builders.map((b) => b.id)
  assert.deepEqual(
    builders('desktop app, web app, React, Vite, TypeScript, Electron').sort(),
    ['build-desktop', 'build'].sort(),
  )
  assert.ok(!builders('React Vite TypeScript').includes('build-mobile'))
  assert.ok(builders('React Native mobile app').includes('build-mobile'))
})

test('only detected previews follow a refreshed stack until the operator edits', () => {
  const library = openLibrary()
  const plan = planTeam(library, project, brief, { revision })
  const fresh = planTeam(library, project, 'Electron', { revision })
  const refresh = {
    type: 'refresh' as const,
    previous: plan,
    plan: fresh,
    detectedBrief: 'Electron',
  }
  const detected = planTransition(startPlan, { type: 'edit', brief, detected: true })
  const generate = { type: 'generate' as const, plan }
  const preview = planTransition(detected, generate)
  assert.equal(planTransition(preview, refresh).brief, 'Electron')
  assert.equal(planTransition(preview, { ...refresh, detectedBrief: '' }), startPlan)
  const edited = planTransition(preview, { type: 'edit', brief: 'My requirements' })
  assert.equal(planTransition(planTransition(edited, generate), refresh).brief, 'My requirements')
})

test('API development outranks native integration in a desktop checkout', () => {
  const brief = 'A backend API for reservations and payments with no mobile app.'
  const team = staffProject(openLibrary(), brief, ['Electron', 'desktop', 'React', 'TypeScript'])
  assert.deepEqual(
    team.builders.map((person) => person.jobTitle),
    ['Backend engineer', 'Full-stack engineer'],
  )
  assert.ok(team.reviewers.some((person) => person.jobTitle === 'API tester'))
})

test('out-of-scope specialties do not outrank project requirements or hide reported failures', () => {
  const rows = openLibrary()
  const choose = (brief: string) => staffProject(rows, brief, ['iOS', 'Android', 'React Native'])
  for (const brief of [
    'A backend API with no mobile app',
    'Build the backend without iOS or Android support.',
    'Backend only, don’t build a native mobile app.',
  ]) {
    const crew = choose(brief)
    assert.equal(crew.builders[0].jobTitle, 'Backend engineer')
    assert.ok(!teamMembers(crew).some((m) => m.jobTitle?.startsWith('Mobile')), brief)
  }
  assert.ok(
    planTeam(rows, project, 'No payments appear in the dashboard', { revision }).matches.has(
      'payments',
    ),
  )
  assert.ok(
    !planTeam(rows, project, 'No payments or billing needed', { revision }).matches.has('payments'),
  )
  assert.equal(choose('No payments appear in the backend').builders[0].jobTitle, 'Backend engineer')
  assert.equal(choose('Android app, no iOS support').builders[0].jobTitle, 'Mobile engineer')
  assert.equal(choose('iOS only, no backend or database').builders[0].jobTitle, 'Mobile engineer')
})

test('moving from a native app to the web can fill reused pipeline slots from chat', () => {
  const rows = openLibrary(undefined, project, ['mobile', 'Swift'])
  const brief = 'Customers need a website where they can sign in.'
  const preview = selection(planTeam(rows, project, brief, { revision }))
  const chat = specialistTeam(rows, project, brief, [])
  const titles = (team: typeof chat) =>
    [...team.crew.builders, ...team.crew.reviewers].map((p) => p.jobTitle).sort()
  assert.deepEqual(titles(chat), titles(preview))
  assert.deepEqual(titles(chat), [
    'Backend engineer',
    'Browser tester',
    'Frontend engineer',
    'Security reviewer',
  ])
  assert.ok(chat.hires.every((p) => p.repo === project && !rows.some((r) => r.id === p.id)))
  assert.equal(specialistTeam([...rows, ...chat.hires], project, brief, []).hires.length, 0)
  const excluded = specialistTeam(rows, project, brief, [], {
    included: [],
    excluded: ['build', 'test'],
  })
  assert.ok(
    !excluded.hires.some(
      (p) => p.jobTitle === 'Frontend engineer' || p.jobTitle === 'Browser tester',
    ),
  )
})
test('plain language design, sales reports and account issues reach their specialists', () => {
  const rows = openLibrary()
  for (const [description, role] of [
    ['Redo the look of my website and make it easier to use', 'Product designer'],
    ['Build a landing page for our flower shop', 'Product designer'],
    ['Create a dashboard from our Excel sales reports', 'Data engineer'],
    ['Users cannot log in on our website', 'Security reviewer'],
    ['An online store with checkout and inventory tracking', 'Security reviewer'],
  ]) {
    const crew = selection(planTeam(rows, project, description, { revision })).crew
    assert.ok(
      teamMembers(crew).some((p) => p.jobTitle === role),
      description,
    )
    assert.deepEqual(crew.builders, staffProject(rows, description, []).builders)
  }
})

test('omitted customer features do not count as expertise and broken sign-in still does', () => {
  const brief = staffingTerms(
    'An online store without checkout. No sign-in or passwords. Skip spreadsheets.',
  )
  assert.ok(!brief.has('security'))
  assert.ok(!brief.has('analytics'))
  assert.ok(staffingTerms('No login works on our website').has('security'))
  assert.ok(!matchesExpertise('React Native', staffingTerms('React website')))
  assert.ok(!matchesExpertise('End-to-end features', staffingTerms('I want to start')))
  assert.ok(matchesExpertise('React Native', staffingTerms('Build an iOS client')))
})

test('revising requirements retains named proposals, deliberate assignments and automatic slots', () => {
  const library: ReturnType<typeof openLibrary> = []
  const plan = planTeam(library, project, brief, { revision })
  const proposed = plan.options.first.find(
    (row) =>
      row.hire &&
      row.person.id !== plan.picks.first?.person.id &&
      row.person.id !== plan.picks.second?.person.id,
  )!
  assert.ok(proposed)
  const edited = planTransition(
    { phase: 'preview', plan, brief },
    { type: 'pick', duty: 'first', id: proposed.person.id },
  )
  const manual = planTransition(edited, { type: 'pick', duty: 'second', id: '' })
  const change = planTransition(manual, { type: 'edit', brief })
  const updated = planTransition(change, {
    type: 'edit',
    brief: 'An accessible online shop with payments',
  })
  assert(updated.phase === 'brief')
  const next = planTeam(library, project, updated.brief, { revision }, updated.previous)
  const preview = planTransition(updated, { type: 'generate', plan: next })
  assert(preview.phase === 'preview')
  assert.deepEqual(preview.plan.picks.first, proposed)
  assert.equal(preview.plan.picks.second, undefined)
  assert.deepEqual(next.options.first, plan.options.first)
  assert.deepEqual(library, [])
  const replacement = planTransition(updated, {
    type: 'edit',
    brief: 'A completely different idea',
    replace: true,
  })
  assert(replacement.phase === 'brief' && !replacement.previous)
  const other = planTeam(library, 'elsewhere', brief, { revision }, plan)
  assert(!other.options.first.some((c) => c.person.id === proposed.person.id))
  const removed = planTeam(
    library,
    project,
    brief,
    { revision, staffing: { included: [], excluded: [proposed.person.id] } },
    plan,
  )
  const excluded = planTransition(updated, { type: 'generate', plan: removed })
  assert(excluded.phase === 'preview')
  assert.equal(excluded.plan.picks.first, undefined)
})
test('a pinned second builder does not crowd out the other recommended builder on a revised brief', () => {
  const library = openLibrary()
  const plan = planTeam(library, project, brief, { revision })
  const manual = {
    ...plan,
    edited: ['second' as const],
    picks: { ...plan.picks, second: plan.picks.first, first: undefined },
  }
  const next = planTransition(
    { phase: 'preview', brief, plan: manual },
    { type: 'refresh', previous: manual, plan },
  )
  assert(next.phase === 'preview')
  assert.equal(next.plan.picks.first, plan.picks.second)
  assert.equal(next.plan.picks.second, plan.picks.first)
})

test('a scoped request for specialists can override project priorities without changing other goals', () => {
  const rows = openLibrary()
  const crew = staffProject(
    rows,
    'Build a Python API with PostgreSQL analytics and login security',
    [],
  )
  const staffing = { included: teamMembers(crew).map((p) => p.id), excluded: [] as string[] }
  const defaults = structuredClone(staffing)
  const ticket = {
    title: 'Redesign the desktop app dialogs',
    claim: 'Improve the React UI, typography, accessibility and keyboard focus.',
    crew,
  } as ProductionState['tickets'][number]
  const context = staffingContext(ticket, 'Please bring in more specialists')
  assert.equal(goalStaffing(ticket, staffing), staffing)
  const { crew: updated, hires } = specialistTeam(
    rows,
    project,
    context,
    [],
    staffing,
    undefined,
    undefined,
    ticket,
  )
  assert.deepEqual(updated.builders.map((p) => p.jobTitle).sort(), [
    'Desktop engineer',
    'Product designer',
  ])
  assert.deepEqual(updated.reviewers.map((p) => p.jobTitle).sort(), [
    'Accessibility reviewer',
    'Browser tester',
  ])
  assert.deepEqual(
    [updated.lead, updated.delivery, updated.quality],
    [crew.lead, crew.delivery, crew.quality],
  )
  assert.deepEqual(hires, [])
  const preview = staffingPreview({ ...ticket, phase: 'paused' }, { crew: updated, hires })
  assert.match(preview, /goal stays paused/)
  for (const member of [...updated.builders, ...updated.reviewers])
    assert(preview.includes(member.name))
  assert.match(
    staffingPreview({ ...ticket, phase: 'building' }, { crew: updated, hires }),
    /next handoff/,
  )
  assert.match(staffingPreview({ ...ticket, phase: 'failed' }, { crew: updated, hires }), /retry/)
  const reassigned = {
    ...ticket,
    crew: updated,
    teamUpdate: { revision: 4, request: 'Please bring in more specialists' },
  }
  const continued = staffProject(
    rows,
    'Also preserve the title',
    [],
    goalStaffing(reassigned, staffing),
  )
  const ids = (team: typeof crew) =>
    teamMembers(team)
      .map((p) => p.id)
      .sort()
  assert.deepEqual(ids(continued), ids(updated))
  assert.deepEqual(staffing, defaults)
  assert.deepEqual(ids(staffProject(rows, context, [], staffing)), ids(crew))
  const owner = crew.builders[0].id
  const excluded = [updated.builders[0].id]
  const scoped = specialistTeam(
    rows,
    project,
    context,
    [],
    { ...staffing, excluded },
    undefined,
    owner,
    ticket,
  )
  assert.equal(scoped.crew.builders[0].id, owner)
  assert(!ids(scoped.crew).includes(excluded[0]))
})
test('a paused ticket can receive a team update in its room without guessing between assignments', () => {
  const post = {
    id: 'p',
    repo: project,
    author: 'You',
    body: 'Help with drafts',
    channel: 'general',
    created: 1,
  }
  const ticket = {
    id: 'a',
    phase: 'paused',
    conversational: true,
    crew: staffProject(openLibrary(), brief, []),
  } as ProductionState['tickets'][number]
  const link = { ticket, post, label: 'Drafts', detail: '' }
  const links = [link]
  const rooms = new Map([[post, links]])
  assert.equal(channelAssignment(rooms, 'general'), ticket)
  assert.equal(channelAssignment(rooms, 'elsewhere'), undefined)
  links.push({ ...link, ticket: { ...ticket, id: 'b' } })
  assert.equal(channelAssignment(rooms, 'general'), undefined)
})

test('a narrow web or desktop layout is not a request to staff a native application', () => {
  const rows = openLibrary()
  for (const phrase of [
    'On mobile use a full-page canvas.',
    'A mobile-friendly website',
    'Check the mobile layout',
    'Test at mobile widths',
    'Mobile browser support',
  ]) {
    const brief =
      'Redesign the desktop app modals with CSS and accessible keyboard focus. ' + phrase
    const plan = planTeam(rows, project, brief, { revision })
    assert(!plan.matches.has('mobile'), phrase)
    assert(
      !teamMembers(selection(plan).crew).some((person) => person.jobTitle?.startsWith('Mobile')),
      phrase,
    )
  }
  const split = staffProject(rows, 'A mobile-friendly website and an Android app.', [])
  assert(split.builders.some((p) => p.id === 'build-mobile'))
  assert(staffingTerms('A website and a mobile app').has('mobile'))
  assert(staffingTerms('An app on mobile').has('mobile'))
})

test('staffing follows the selected platform rather than alternatives in a lead question', () => {
  const rows = openLibrary()
  for (const question of [
    'Which platform?\n- An iOS or Android mobile app\n- Desktop app\n- A website',
    'Should we add an iOS or Android mobile app, a desktop app or a website?',
  ]) {
    const ticket = {
      title: 'Booking service',
      claim: 'Build a booking page.',
      clarifications: [{ question, answer: 'A website.' }],
    } as ProductionState['tickets'][number]
    const brief = staffingContext(ticket, 'Bring in the right specialists')
    assert.doesNotMatch(brief, /android|ios|desktop/i)
    const updated = staffProject(rows, brief, ['mobile', 'SwiftUI'])
    assert.ok(updated.builders.some((p) => p.jobTitle === 'Frontend engineer'))
    assert.ok(!teamMembers(updated).some((p) => p.jobTitle?.startsWith('Mobile')))
  }
})
test('a later scope change retires an earlier platform request and allows reinstatement', () => {
  const rows = openLibrary()
  const ticket = {
    title: 'Booking service',
    claim: 'Build a mobile app for iOS and Android with an API and database.',
    clarifications: [
      { question: 'Requested changes', answer: 'Skip mobile. Build a website instead.' },
    ],
  } as ProductionState['tickets'][number]
  const brief = staffingContext(ticket, 'Bring in the right specialists')
  const crew = staffProject(rows, brief, ['mobile', 'SwiftUI'])
  assert.ok(!teamMembers(crew).some((p) => p.jobTitle?.startsWith('Mobile')))
  assert.ok(staffingTerms(brief).has('api'))
  assert.ok(staffingTerms(brief + '\nAlso add Android.').has('mobile'))
  assert.ok(staffingTerms('Include Android. No iOS.').has('mobile'))
  assert.ok(staffingTerms('No payments appear on the invoice.').has('security'))
  assert.equal(ticket.claim, 'Build a mobile app for iOS and Android with an API and database.')
})
