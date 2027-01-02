import { test } from 'node:test'
import assert from 'node:assert/strict'
import { projectBrief, resolveTeamBrief, teamBrief } from '../src/team/teamBrief.ts'
test('ordinary project requests open a preview without commandeering staffing or product work', () => {
  assert.equal(
    teamBrief('Can you put together a team for an iOS app with a Python API?'),
    'an iOS app with a Python API',
  )
  assert.equal(
    teamBrief('Generate a team: Inventory dashboard\nPostgres and TypeScript'),
    'Inventory dashboard\nPostgres and TypeScript',
  )
  assert.equal(teamBrief('Please assemble a project team.'), '')
  for (const request of [
    'Hire more agents for this task',
    'Build a team chat app',
    'Do we need to build a team for this?',
    'Don’t generate a team',
    '“Put together a team for checkout”',
    'Create a team settings page',
  ])
    assert.equal(teamBrief(request), undefined)
})

test('planning for that follows the intended conversation and excludes private and unconfirmed material', () => {
  const root = {
    id: 'a',
    repo: 'shop',
    channel: 'general',
    created: 1,
    body: 'Clients book a pickup time.',
    author: 'You',
  }
  const rows = [
    root,
    { ...root, id: 'b', parent: 'a', body: 'Let them pay online.' },
    { ...root, id: 'c', parent: 'a', author: 'Lee', body: 'Perhaps Android?' },
    {
      ...root,
      id: 'd',
      parent: 'a',
      body: 'private',
      memoryReceipt: { phase: 'unconfirmed' as const, scope: 'personal' as const },
    },
    { ...root, id: 'e', channel: '@lee', body: 'dm' },
    { ...root, id: 'f', repo: 'other', body: 'unrelated' },
  ]
  rows.push({ ...root, repo: 'other', id: 'd', body: 'foreign' })
  const brief = teamBrief('Can you assemble a team for that?')!
  const expected = 'Clients book a pickup time.\nLet them pay online.'
  assert.equal(resolveTeamBrief(brief, rows, 'shop', 'general'), expected)
  const later = [...rows, { ...root, id: 'g', body: 'Separate request' }]
  assert.equal(resolveTeamBrief(brief, later, 'shop', 'general', 'a'), expected)
  assert.equal(resolveTeamBrief(brief, later, 'shop', 'general', 'missing'), '')
  assert.equal(resolveTeamBrief(brief, [...rows, root], 'shop', 'general'), '')
  assert.equal(resolveTeamBrief('a desktop app', rows, 'shop', 'general'), 'a desktop app')
  assert.equal(resolveTeamBrief(brief, [], 'shop', 'general'), '')
})

test('channel planning carries additive requirements without crossing threads or private boundaries', () => {
  const root = {
    id: 'project',
    repo: 'bakery',
    channel: 'general',
    author: 'You',
    created: 1,
    body: 'Customers order cakes from their phones.',
  }
  const payment = { ...root, id: 'payment', created: 2, body: 'Also accept card payments.' }
  const pickup = { ...root, id: 'pickup', created: 3, body: 'And let them book a pickup time.' }
  const rows = [
    root,
    { ...root, id: 'sibling', parent: root.id, body: 'Separate thread.' },
    { ...root, id: 'advice', author: 'Ari', body: 'Maybe Android?' },
    payment,
    pickup,
  ]
  const brief = teamBrief('Could you spin up a team for what we just talked about?')!
  const read = (posts: (typeof root)[], parent?: string) =>
    resolveTeamBrief(brief, posts, 'bakery', 'general', parent)
  assert.equal(read(rows), [root.body, payment.body, pickup.body].join('\n'))
  assert.equal(read(rows, pickup.id), pickup.body)
  const other = { ...pickup, id: 'other', body: 'An invoice database.' }
  assert.equal(read([...rows, other]), other.body)
  const receipt = {
    ...payment,
    memoryReceipt: { phase: 'unconfirmed' as const, scope: 'personal' as const },
  }
  assert.equal(read([root, receipt, pickup]), pickup.body)
  assert.equal(read([root, payment, payment, pickup]), pickup.body)
  assert.equal(
    read([root, { ...payment, channel: '@ari' }, pickup]),
    [root.body, pickup.body].join('\n'),
  )
  assert.equal(read([{ ...root, body: 'x'.repeat(6000) }, pickup]), '')
  assert.equal(teamBrief('Set up a team chat app'), undefined)
})

test('a project-wide staffing request uses the detected stack, never an unrelated chat or a guessed brief', () => {
  const posts = [
    {
      id: 'a',
      author: 'You',
      repo: 'shop',
      channel: 'general',
      created: 1,
      body: 'Where is Settings?',
    },
  ]
  const summary = projectBrief(
    ['desktop', 'web', 'website', 'React', 'Electron'],
    ['react', 'TypeScript'],
  )
  assert.equal(
    summary,
    'Plan for the detected stack including desktop app, web app, React, Electron, and TypeScript.',
  )
  for (const input of [
    'Build a team for this project',
    'Generate a team for our repo',
    'Assemble a team',
  ]) {
    const brief = teamBrief(input)!
    assert.equal(resolveTeamBrief(brief, posts, 'shop', 'general', undefined, summary), summary)
    assert.equal(resolveTeamBrief(brief, posts, 'shop', 'general'), '')
  }
  assert.equal(projectBrief([]), '')
  assert.equal(
    resolveTeamBrief('a mobile app', posts, 'shop', 'general', undefined, summary),
    'a mobile app',
  )
  assert.equal(resolveTeamBrief('that', [], 'shop', 'general', undefined, summary), '')
})

test('a project description and staffing question in one turn use the supplied brief', () => {
  const need = 'I run a bakery. Customers should book pickup slots and pay online.'
  for (const question of [
    'Can you put a team together for this?',
    'Who would you put on this project?',
    'What team do I need?',
    'Could you suggest a team for it?',
  ]) {
    const brief = teamBrief(need + ' ' + question)!
    assert.equal(brief, need)
    assert.equal(teamBrief(need + '\n' + question), need)
    assert.equal(
      resolveTeamBrief(brief, [], 'bakery', 'general', undefined, 'Existing desktop stack'),
      need,
    )
  }
  assert.equal(teamBrief('Put a team together for a mobile app.'), 'a mobile app')
  assert.equal(teamBrief('I need a team to build a booking site.'), 'a booking site')
  assert.equal(teamBrief('What team do we need for a booking site?'), 'a booking site')
  assert.equal(teamBrief('Can you put our crew together?'), '')
  for (const text of [
    'I need a team settings page.',
    'No thanks. Build a team chat app.',
    'Please write this copy: “What team do I need?”',
    'Do not hire anyone. Create a team.',
    'Who is on this project?',
    'Hire more people for this task',
    'Build a new website. Then deploy it.',
  ])
    assert.equal(teamBrief(text), undefined, text)
})

test('automatic team requests distinguish the checkout from conversational and supplied requirements', () => {
  const summary = projectBrief(['React', 'desktop'])
  const body = 'We need an iPhone app for scheduling appointments.'
  const posts = [{ author: 'You', body, created: 1, id: '1', repo: 'app', channel: 'general' }]
  function resolve(input: string) {
    const brief = teamBrief(input)
    assert.notEqual(brief, undefined, input)
    return resolveTeamBrief(brief!, posts, 'app', 'general', undefined, summary)
  }
  for (const input of [
    'Auto gen a team based on project requirements',
    'Can you auto-gen a team based on this project’s stack?',
    'Please staff this project.',
    'Who should we bring in for this repo?',
    'Create our team using the overview of this workspace',
  ])
    assert.equal(resolve(input), summary, input)
  assert.equal(resolve('Generate a team based on the requirements we just discussed'), body)
  assert.equal(resolve('Who do we need for this?'), body)
  assert.equal(
    resolve('Generate a team based on a payments API and a mobile app'),
    'a payments API and a mobile app',
  )
  assert.equal(
    resolve('We want a billing dashboard. Who would you recommend for this project?'),
    'We want a billing dashboard.',
  )
  for (const input of [
    'Staff this project page with avatars',
    'Should we auto gen a team?',
    'Who do we need for this bug?',
    'Who should we bring in for this issue?',
    'Build a team management app using this stack',
    'Do not staff this project.',
  ])
    assert.equal(teamBrief(input), undefined, input)
})
