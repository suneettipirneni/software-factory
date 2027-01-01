import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { openStore } from '../server/storage.ts'
import { productionService } from '../server/production/service.ts'
import type { ProductionAction } from '../shared/production/contracts.ts'

test('parallel dispatch gives only the related lead and comparison a bounded check', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-learning-'))
  const project = 'local/' + basename(cwd)
  const db = openStore(cwd, ':memory:')
  const models = ['first', 'second', 'third', 'fourth']
  const leads: string[] = []
  const briefs: string[] = []
  const service = productionService({
    cwd,
    binary: 'unused',
    storage: db,
    check() {},
    catalog: async () => models.map((id) => ({ id, default: false, efforts: ['medium'] })),
    inspect: async (_cwd, _bin, _item, _signal, _progress, _seed, lifecycle) => {
      leads.push(lifecycle ?? '')
      return { type: 'ready', plan: 'Regression', observation: { command: 'ls', exit: 0 } }
    },
    compare: (options) => {
      briefs.push(options.task)
      return new Promise(() => {})
    },
  })
  t.after(() => {
    service.close()
    db.close()
    rmSync(cwd, { recursive: true, force: true })
  })
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd })
  git('init', '-q')
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@localhost',
    'commit',
    '--allow-empty',
    '-qm',
    'base',
  )
  function act(action: ProductionAction) {
    service.handle({ project, action, revision: db.readProduction(project)?.revision ?? 0 })
    return db.readProduction(project)!
  }
  const skills = {
    'design-principles': 'Keep draft edits.',
    'project-goals': 'Never lose a draft.',
    'empirical-research': 'Test cancellation.',
  }
  act({ type: 'skills', skills })
  const intake = (title: string) =>
    act({
      type: 'intake',
      title,
      source: 'Team',
      claim: 'Improve ' + title,
      principle: skills['design-principles'],
      goal: skills['project-goals'],
      verify: 'node --test',
      models,
    })
  const state = intake('Checkout private-sentinel')
  const prior = state.tickets[0]
  prior.phase = 'landed'
  prior.result = {
    verdict: 'winner',
    winner: 0,
    patch: 'private-sentinel',
    assessment: 'private-sentinel',
    rounds: 2,
    evidence: [
      {
        role: 'builder',
        candidate: 0,
        round: 2,
        model: 'first',
        command: 'node --test',
        exitCode: 0,
        output: 'private-sentinel',
      },
    ],
  }
  state.history.unshift({
    id: prior.id,
    at: Date.now(),
    message: 'private-sentinel',
    outcome: 'landed',
  })
  db.saveProduction(project, state)
  for (const title of ['cart validation', 'calendar scheduling']) {
    const ticket = intake(title).tickets.find((t) => t.title === title)!
    act({ type: 'research', id: ticket.id })
  }
  await tick()
  assert.equal(briefs.length, 2)
  assert.equal(leads.filter(Boolean).length, 1)
  assert.match(leads.find(Boolean)!, /counterexample/)
  assert.match(
    briefs.find((s) => s.includes('cart validation'))!,
    /counterexample/,
  )
  assert.doesNotMatch(
    briefs.find((s) => s.includes('calendar scheduling'))!,
    /counterexample/,
  )
  assert.doesNotMatch(JSON.stringify([...briefs, ...leads]), /private-sentinel/)
})
