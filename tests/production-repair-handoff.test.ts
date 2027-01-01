import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import type { CandidateOptions } from '../server/production/candidates.ts'
import type { Ticket } from '../shared/production/contracts.ts'
import { trial } from './repairTrial.ts'

// Exercise runCandidates, trialTurn, proof collection and the activity reporter.
const fixture = new URL('./repairTrial.ts', import.meta.url).href
const hooks = registerHooks({
  resolve(name, context, next) {
    const caller = context.parentURL
    if (
      (caller?.endsWith('/production/candidates.ts') &&
        [
          './turn.ts',
          './candidatesGit.ts',
          '../../shared/production/contracts.ts',
          '../../shared/models.ts',
          'node:crypto',
        ].includes(name)) ||
      (caller?.endsWith('/production/candidatesTurn.ts') && name === './turn.ts') ||
      (caller?.endsWith('/production/activity.ts') &&
        name === '../../shared/production/toolkits.ts')
    )
      return { shortCircuit: true, url: fixture }
    return next(name, context)
  },
})
const { runCandidates } = await import('../server/production/candidates.ts')
const { reporter } = await import('../server/production/activity.ts')
hooks.deregister()

const title = 'invisible workshop title'
const retry = 'misleading Retry'
const left = `A: ${title}. B: ${retry}.`
const right = `A: ${retry}. B: ${title}.`
const event = (item: object) => JSON.stringify({ type: 'item.completed', item })
const message = (text: string) => event({ type: 'agent_message', text })
const check = (command: string) =>
  event({
    type: 'command_execution',
    command,
    exit_code: 0,
    status: 'completed',
    aggregated_output: 'ok 1 - workshop\n# tests 1\n# pass 1\n# fail 0',
  })
const checks = [check('cd A && node --test'), check('cd B && node --test')]
const ballot = (reason: string, repair = ['A', 'B']) =>
  message(JSON.stringify({ vote: 'A', decision: 'continue', repair, reason }))
const pass = message(JSON.stringify({ vote: 'A', decision: 'pass', reason: 'Both fixed.' }))
function setup() {
  trial.first = 0
  const drafts: NonNullable<CandidateOptions['drafts']> = [undefined, undefined]
  const options: CandidateOptions = {
    task: 'Workshop',
    verify: 'node --test',
    mode: 'research',
    cwd: '.',
    binary: '',
    commit: 'a'.repeat(40),
    models: ['private0', 'private1', 'private2', 'private3'],
    signal: new AbortController().signal,
    requiredCases: ['workshop'],
    onDraft: (id, draft) => {
      drafts[id] = structuredClone(draft)
    },
  }
  return { options, drafts }
}

function assignments(prompts: string[]) {
  let correct = 0
  for (const [id, prompt] of prompts.entries()) {
    assert.doesNotMatch(prompt, /private\d|Reviewer [12]|candidate [12]|Vote A/i)
    for (const [reason, label] of [
      [left, id ? 'B' : 'A'],
      [right, id ? 'A' : 'B'],
    ]) {
      const blocks = prompt.split('\n\n').filter((block) => block.includes(reason))
      assert.equal(blocks.length, 1)
      if (blocks[0].includes('Your copy is ' + label + ' in this report.')) correct++
    }
  }
  return correct
}

test('opposite assignments survive failed repairs and JSON resume with fresh checks and split votes', async () => {
  const { options, drafts } = setup()
  const live: string[] = []
  trial.turn = async (slot, prompt) => {
    if (slot >= 2) return [...checks, ballot(slot === 2 ? left : right)]
    if (prompt.includes(title)) {
      live[slot] = prompt
      throw Error('interrupted')
    }
    return [check(options.verify), message('Built')]
  }
  await assert.rejects(runCandidates(options), /interrupted/)
  const resumed: string[] = []
  trial.first = 1
  trial.turn = async (slot, prompt) => {
    if (slot >= 2) return [...checks, pass]
    resumed[slot] = prompt
    return [check(options.verify), message('Corrected')]
  }
  const result = await runCandidates({ ...options, drafts: JSON.parse(JSON.stringify(drafts)) })
  assert.equal(result.verdict, 'tie')
  assert.deepEqual(result.alternatives, ['0+++', '1+++'])
  assert.equal(result.evidence.length, 6)
  for (const proof of result.evidence) assert.deepEqual(proof.replayed, ['workshop'])
  assert.deepEqual([assignments(live), assignments(resumed)], [4, 4])
})

test('reversed reports and swapped letters still stall despite changed patches', async () => {
  const { options } = setup()
  let reviews = 0
  trial.turn = async (slot) => {
    if (slot < 2) return [check(options.verify), message('Edited')]
    const second = reviews++ >= 2
    assert.ok(reviews <= 4)
    trial.first = 1
    if (slot === (second ? 3 : 2)) await new Promise((resolve) => setImmediate(resolve))
    const reason = (slot === 2) !== second ? left : right
    return [...checks, ballot(reason + (slot === 2 ? ' On load.' : ' After refresh.'))]
  }
  const result = await runCandidates(options)
  assert.equal(result.verdict, 'blocked')
  assert.equal(result.rounds, 2)
  assert.match(result.assessment, /without progress/)
})

test('a manager handoff survives unrelated activity once and a new finding still appears', () => {
  const ticket = { phase: 'building' } as Ticket
  const report = reporter(
    ticket,
    new AbortController().signal,
    'Build',
    undefined,
    'Engineering manager',
  )
  report('handoff', title, 'Engineering')
  report('action', 'Reviewing')
  report('handoff', title, 'Engineering')
  report('handoff', retry, 'Engineering')
  assert.deepEqual(
    ticket.worklog?.map((row) => row.text),
    [title, 'Reviewing', retry],
  )
})

test('legacy prose stays unassigned and successive findings for one copy all reach only its engineer', async () => {
  const { options } = setup()
  const legacy = 'Old report mentions B but has no recorded assignment.'
  options.drafts = [{ patch: 'old', requiredCases: [], feedback: [legacy] }, undefined]
  const prompts: string[][] = [[], []]
  let attempts = 0
  trial.turn = async (slot, prompt) => {
    if (slot < 2) {
      prompts[slot].push(prompt)
      return [check(options.verify), message('Edited')]
    }
    if (slot === 3 || attempts >= 2) return [...checks, pass]
    if (++attempts === 1) return [checks[0], ballot(title, ['A'])]
    return [checks[1], ballot(retry, ['A'])]
  }
  const result = await runCandidates(options)
  assert.equal(result.rounds, 2)
  assert.ok(prompts[0][0].includes(legacy))
  assert.doesNotMatch(prompts[0][0], /Your copy is/)
  assert.equal(prompts[1].length, 1)
  assert.doesNotMatch(prompts[1][0], /Old report|invisible workshop title|misleading Retry/)
  const blocks = prompts[0][1].split('\n\n').filter((block) => block.includes('Your copy is A'))
  assert.equal(blocks.length, 2)
  assert.ok(blocks[0].includes(title))
  assert.ok(blocks[1].includes(retry))
})

test('the manager sees stable version numbers across shuffles and a distinct repair is announced', async () => {
  const ticket = { phase: 'building' } as Ticket
  for (const [first, reason] of [
    [0, left],
    [1, right],
    [0, 'A: missing price.'],
  ] as const) {
    const { options } = setup()
    trial.first = first
    const report = reporter(ticket, options.signal, 'Build', undefined, 'Engineering manager')
    options.manager = { report, assignee: (slot) => 'Desk ' + (slot + 1) }
    let count = 0
    trial.turn = async (slot) => {
      if (slot < 2) return [check(options.verify), message('Built')]
      return [...checks, count++ === 0 ? ballot(reason) : pass]
    }
    await runCandidates(options)
    report('action', 'Checking again')
  }
  const updates = ticket.worklog!.filter((row) => row.kind === 'handoff')
  assert.equal(updates.length, 2)
  assert.match(updates[0].text, /version 1: invisible workshop title. version 2: misleading Retry/)
  assert.match(updates[1].text, /version 1: missing price/)
})

test('an interrupted peer cannot clear the other outstanding report from a restored copy', async () => {
  const { options, drafts } = setup()
  trial.turn = async (slot, prompt) => {
    if (slot >= 2) return [...checks, ballot(slot === 2 ? left : right)]
    if (prompt.includes(title)) throw Error('interrupted')
    return [check(options.verify), message('Built')]
  }
  await assert.rejects(runCandidates(options), /interrupted/)
  trial.turn = async (slot) => {
    if (slot < 2) return [check(options.verify), message('Resumed')]
    if (slot === 2) return [...checks, pass]
    await new Promise((resolve) => setImmediate(resolve))
    throw Error('peer stopped')
  }
  await assert.rejects(
    runCandidates({ ...options, drafts: structuredClone(drafts) }),
    /peer stopped/,
  )
  const prompts: string[] = []
  trial.turn = async (slot, prompt) => {
    if (slot >= 2) return [...checks, pass]
    prompts[slot] = prompt
    return [check(options.verify), message('Corrected')]
  }
  await runCandidates({ ...options, drafts: structuredClone(drafts) })
  assert.equal(assignments(prompts), 4)
})

test('an explicit finding survives the failure of its own follow-up check', async () => {
  const { options, drafts } = setup()
  trial.first = 0
  let attempts = 0
  trial.turn = async (slot) => {
    if (slot < 2) return [check(options.verify), message('Built')]
    if (slot === 3) return [...checks, pass]
    if (!attempts++) return [checks[0], ballot(title, ['A'])]
    throw Error('lost verification')
  }
  await assert.rejects(runCandidates(options), /lost verification/)
  assert.deepEqual(drafts[0]?.feedback, [{ copy: 'A', reason: title }])
  assert.deepEqual(drafts[1]?.feedback, [])
})

test('manager keeps supporting sentences with each defect while suppressing reordered duplicates', () => {
  const ticket = { phase: 'building' } as Ticket
  const report = reporter(
    ticket,
    new AbortController().signal,
    'Build',
    undefined,
    'Engineering manager',
  )
  const first = 'version 2: Retry charges twice. A second click bills again.'
  const second = 'version 1: Title hidden. It clips at 320px.'
  report('handoff', first + ' ' + second)
  report('action', 'Checking')
  report('handoff', second + ' ' + first)
  assert.deepEqual(
    ticket.worklog?.filter((r) => r.kind === 'handoff').map((r) => r.text),
    [first + ' ' + second],
  )
})

test('manager diagnostics retain long assigned reports and indicate oversized input', async () => {
  const { managerContext } = await import('../server/production/recovery.ts')
  const current = [{ copy: 'B', reason: 'A: ' + 'detail '.repeat(340) + 'B: ' + retry }]
  assert.deepEqual(JSON.parse(managerContext('repair', { current })).observations.current, current)
  assert.equal(JSON.parse(managerContext('repair', Array(40).fill(current))).incomplete, true)
})
