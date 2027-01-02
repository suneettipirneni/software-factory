import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { productionService } from '../server/production/service.ts'
import { openStore } from '../server/storage.ts'
import { setTimeout as delay } from 'node:timers/promises'
import type { ProductionAction } from '../shared/production/contracts.ts'
import { pausedGuidance } from '../shared/production/runnerGuidance.ts'
import { workConversation, reporter } from '../server/production/activity.ts'
import type { Ticket } from '../shared/production/contracts.ts'
import { isolatedTurn } from '../server/production/turn.ts'

test('an isolated worker disconnects, reports one public error, and completes a manual retry', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'runner-retry-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const priorHome = process.env.HOME
  process.env.HOME = cwd
  t.after(() => {
    if (priorHome === undefined) delete process.env.HOME
    else process.env.HOME = priorHome
  })
  const binary = resolve('tests/fixtures/production-codex.cjs')
  const activity: string[] = []
  const run = (prompt: string) =>
    isolatedTurn(
      { cwd, binary, signal: new AbortController().signal, observe: (line) => activity.push(line) },
      cwd,
      'read-only',
      'one',
      prompt,
    )

  const message = 'The runner connection was interrupted. Check the connection and retry.'
  await assert.rejects(run('Exit the fixture'), { message })
  assert.deepEqual(
    activity
      .map((line) => JSON.parse(line))
      .filter((e) => e.type === 'error')
      .map((e) => e.message),
    [message],
  )
  const events = await run('Act as the engineering manager. Duplicate start response fixture')
  assert.equal(JSON.parse(events.at(-1)!).type, 'turn.completed')
})

test('a runner rejection after catalog selection reaches the saved goal and Activity without diagnostics', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'runner-rejection-'))
  const cwd = join(folder, 'checkout')
  execFileSync('git', ['init', '-q', cwd])
  execFileSync('git', [
    '-C',
    cwd,
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--no-gpg-sign',
    '--allow-empty',
    '-qm',
    'baseline',
  ])
  const priorHome = process.env.HOME
  process.env.HOME = folder
  t.after(() => {
    if (priorHome === undefined) delete process.env.HOME
    else process.env.HOME = priorHome
    rmSync(folder, { recursive: true, force: true })
  })
  const binary = join(folder, 'runner.cjs')
  const diagnostic = 'token-SYNTHETIC /private/example https://example.invalid/login'
  const response = { id: 2, error: { data: { code: 'model_not_found' }, message: diagnostic } }
  writeFileSync(
    binary,
    `#!/usr/bin/env node
require('node:readline').createInterface({input: process.stdin}).on('line', line => {
  const {id, method} = JSON.parse(line)
  if (method === 'initialize') console.log(JSON.stringify({id, result: {}}))
  if (method === 'thread/start') {
    console.log(JSON.stringify({id: 1, error: {message: 'Authentication required'}}))
    console.log(JSON.stringify(${JSON.stringify(response)}))
  }
})
`,
    { mode: 0o700 },
  )

  const storage = openStore(folder, ':memory:')
  const models = ['one', 'two', 'three', 'four']
  let available = models
  const project = 'local/' + basename(cwd)
  const activity: string[] = []
  const service = productionService({
    cwd,
    binary,
    storage,
    check() {},
    catalog: async () => available.map((id) => ({ id, default: false, efforts: ['medium'] })),
    inspect: async (_, binary, ticket, signal) => {
      await isolatedTurn(
        { cwd: folder, binary, signal, observe: (line) => activity.push(line) },
        folder,
        'read-only',
        ticket.models[2],
        'Inspect',
      )
      throw Error('Expected a runner rejection.')
    },
  })
  t.after(() => {
    service.close()
    storage.close()
  })
  const read = () => storage.readProduction(project)!
  const act = (action: ProductionAction) =>
    service.handle({ project, action, revision: read()?.revision ?? 0 })
  act({
    type: 'skills',
    skills: {
      'project-goals': 'Explain failures',
      'design-principles': 'Protect drafts',
      'empirical-research': 'Replay terminal events',
    },
  })
  act({
    type: 'intake',
    title: 'Runner rejection',
    claim: 'Explain the rejection',
    source: 'Team',
    goal: 'Explain failures',
    principle: 'Protect drafts',
    verify: 'node --test',
    models,
  })
  const id = read().tickets[0].id
  act({ type: 'research', id })
  const deadline = AbortSignal.timeout(15000)
  while (service.busy()) await delay(10, undefined, { signal: deadline })
  const state = read()
  const expected =
    'The runner rejected three. Check access in Settings before retrying. This goal keeps the same models.'
  assert.equal(state.tickets[0].phase, 'failed')
  assert.equal(state.tickets[0].error, expected)
  assert.equal(state.history[0].message, expected)
  assert.equal(state.history[0].id, id)
  assert.deepEqual(state.landing.queue, [])
  assert.equal(state.tickets[0].approval, undefined)
  const publicData = JSON.stringify([state, activity])
  for (const secret of diagnostic.split(' ')) assert.equal(publicData.includes(secret), false)

  available = models.slice(0, 3)
  act({ type: 'retry', id })
  while (service.busy()) await delay(10, undefined, { signal: deadline })
  const retried = read().tickets[0]
  assert.equal(retried.phase, 'failed')
  assert.equal(retried.approval, undefined)
  assert.match(
    pausedGuidance(retried.error, retried.models),
    /four is unavailable with medium reasoning/,
  )
})

test('live QA receives intervening issue chat separately from browser proof', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-room-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const signal = new AbortController().signal
  const ticket = { id: 'test', phase: 'building', conversational: true, title: 'Drafts' } as Ticket
  const qa = workConversation(ticket, signal, 'QA', {
    id: 'qa',
    name: 'Chen',
    role: 'Lead',
    expertise: [],
  })!
  t.after(() => qa.close())
  const sender = reporter(
    ticket,
    signal,
    'Build',
    { id: 'eng', name: 'Jo', role: 'Builder', expertise: [] },
    'Builder',
  )
  const events = await isolatedTurn(
    {
      cwd: resolve('.'),
      binary: resolve('tests/fixtures/production-codex.cjs'),
      signal,
      issueChat: qa.chat,
      issueNotice: qa.notify,
      browser: {
        release() {},
        async call() {
          sender('finding', 'Recheck the draft after Escape.')
          return [{ type: 'inputText', text: 'Page content' }]
        },
      },
    },
    cwd,
    'read-only',
    'one',
    'Check live QA delivery',
  )
  assert.match(events.join(''), /Received separate chat context/)
  assert.doesNotMatch(events.join(''), /Recheck the draft/)
  assert.deepEqual(qa.read!('later').messages, [])
})
