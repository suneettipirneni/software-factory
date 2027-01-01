#!/usr/bin/env node
// Scripted app-server transport. Only fixed Git and Node commands run here.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

if (process.argv.includes('--version')) {
  console.log('codex-cli fixture')
  process.exit()
}
if (process.argv[2] === 'login' && process.argv[3] === 'status') process.exit(1)
let scenario = existsSync('review-scenario') ? readFileSync('review-scenario', 'utf8') : ''
const engineer = '11111111-1111-4111-8111-111111111111'
const finding =
  'Five cents expected four but observed five. Round the discount before subtracting it.'
const emit = (event) => console.log(JSON.stringify(event))
let session
createInterface({ input: process.stdin }).on('line', (line) => {
  const { method, id, params } = JSON.parse(line)
  if (method === 'initialize') return emit({ id, result: {} })
  if (method === 'thread/start' || method === 'thread/resume') {
    session = params
    if (params.ephemeral && scenario === 'disconnect') return process.exit(1)
    const thread = {
      id: params.ephemeral ? crypto.randomUUID() : engineer,
      ephemeral: !!params.ephemeral,
    }
    return emit({
      id,
      result: {
        thread,
        model: params.model ?? 'fixture-default',
        approvalPolicy: 'never',
        sandbox: {
          type: 'workspaceWrite',
          networkAccess: params.config['sandbox_workspace_write.network_access'],
          excludeTmpdirEnvVar: true,
          excludeSlashTmp: true,
          writableRoots: params.config['sandbox_workspace_write.writable_roots'],
        },
      },
    })
  }
  if (method !== 'turn/start') return
  const prompt = params.input[0].text
  const reviewing = prompt.startsWith('Factory independent review.')
  const cwd = reviewing
    ? JSON.parse(prompt.split('Protected project directory (JSON): ').at(-1))
    : process.cwd()
  if (reviewing) {
    scenario = readFileSync(cwd + '/review-scenario', 'utf8')
    if (scenario === 'disconnect') return process.exit(1)
  }
  const correcting = prompt.startsWith('Factory review correction.')
  const threadId = params.threadId
  const turnId = crypto.randomUUID()
  const event = (method, data) => emit({ method, params: { threadId, turnId, ...data } })
  event('turn/started', { turn: { id: turnId } })
  const report = (text) =>
    event('item/completed', { item: { type: 'agentMessage', id: 'answer', text } })
  const calendar = scenario.startsWith('calendar')
  function run(command, shell) {
    const exported = scenario === 'scratch' && reviewing && command.startsWith('node ')
    const script = 'export TMPDIR=' + process.cwd() + '\n' + command
    if (exported) command = '/bin/sh -lc ' + JSON.stringify(script).replaceAll('\\n', '\n')
    const item = { type: 'commandExecution', id: command, command }
    event('item/started', { item })
    const [bin, ...args] = command.split(' ')
    const { status, stdout, stderr } = spawnSync(
      shell ? '/bin/sh' : bin,
      shell ? ['-c', shell] : exported ? ['-lc', script] : args,
      { encoding: 'utf8', cwd },
    )
    assert.notEqual(status, null)
    event('item/completed', {
      item: {
        ...item,
        exitCode: status,
        aggregatedOutput: stdout + stderr,
        status: status ? 'failed' : 'completed',
      },
    })
    return status
  }
  if (scenario === 'isolated') {
    if (reviewing) assert.ok(!prompt.includes('EARLIER MACHINE LESSON'))
    else if (!correcting) assert.ok(prompt.includes('EARLIER MACHINE LESSON'))
  }
  if (reviewing) {
    assert.equal(session.sandbox, 'workspace-write')
    assert.notEqual(process.cwd(), cwd)
    assert.notEqual(process.env.TMPDIR, process.cwd())
    assert.ok(!process.env.TMPDIR.startsWith(cwd + '/'))
    assert.deepEqual(session.config['sandbox_workspace_write.writable_roots'], [process.env.TMPDIR])
    writeFileSync('scratch-test', 'OK')
    assert.equal(session.ephemeral, true)
    assert.equal(session.threadId, undefined)
    assert.notEqual(threadId, engineer)
    assert.equal(params.sandboxPolicy, undefined)
    assert.match(prompt, /Apply ten percent off/)
    assert.match(prompt, /price\.mjs/)
    if (scenario !== 'folder')
      assert.ok(prompt.includes('+export const price = c => '), 'review receives the actual patch')
    event('item/completed', {
      turnId: 'stale',
      item: { id: 'stale', type: 'agentMessage', text: 'Verdict: PASS\nStale review.' },
    })
    event('turn/completed', { turn: { id: 'stale', status: 'completed' } })
    if (calendar) {
      assert.equal(run('git diff'), 0)
      const zone =
        scenario === 'calendar-wrong' && readFileSync(cwd + '/date.mjs', 'utf8').includes('slice')
          ? 'UTC'
          : 'America/Los_Angeles'
      const script = `TZ=${zone} node --input-type=module -e 'import assert from "node:assert/strict"; import {dateLabel} from "./date.mjs"; assert.equal(dateLabel("2026-01-01"),"01")'`
      const revised = readFileSync(cwd + '/date.mjs', 'utf8').includes('slice')
      if (revised)
        for (const tz of ['UTC', 'America/Los_Angeles']) {
          const cmd = 'TZ=' + tz + ' node --test'
          assert.equal(run("/bin/zsh -c '" + cmd + "'", cmd), 0)
        }
      const status = run(revised ? '/bin/zsh -c ' + JSON.stringify(script) : script, script)
      report(
        status
          ? 'Verdict: REVISE\n' + finding + ' Date expected first observed previous day.'
          : 'Verdict: PASS\nExpected calendar date January first and observed January first in both zones.\nLesson: ' +
              JSON.stringify({
                scope: 'global',
                trigger: 'date only values at midnight',
                failure: 'local rendering shows the previous calendar day',
                check: 'compare the date in two time zones',
              }),
      )
      return event('turn/completed', { turn: { id: turnId, status: 'completed' } })
    }
    if (scenario === 'hold') return
    if (scenario === 'lesson')
      assert.ok(
        prompt.includes('Lesson:') && prompt.includes('trigger') && prompt.includes('global'),
      )
    if (scenario === 'unsupported') report('Verdict: PASS\nLooks fine.')
    else if (scenario === 'duplicate') {
      assert.equal(run(scenario === 'folder' ? 'cat price.mjs' : 'git diff'), 0)
      assert.equal(run('node --test ordinary.test.mjs'), 0)
      report('Verdict: PASS\nTen dollars expected nine, observed nine.')
    } else {
      assert.equal(run(scenario === 'folder' ? 'cat price.mjs' : 'git diff'), 0)
      const failed = run('node --test boundary.test.mjs')
      if (!failed && scenario === 'scratch')
        assert.equal(
          run(
            `node --input-type=module -e 'import assert from "node:assert"; import {price} from "./price.mjs"; assert.equal(price(5),4)'`,
          ),
          0,
        )
      if (scenario === 'progress' && !failed && run('node --test bands.test.mjs')) {
        const step = Number(readFileSync(cwd + '/bands', 'utf8'))
        report(
          'Verdict: REVISE\n' +
            finding +
            ' Tier ' +
            step +
            ' expected a discount but observed none.',
        )
      } else
        report(
          failed
            ? 'Verdict: REVISE\n' + finding
            : 'Verdict: PASS\nFive cents expected four, observed four.' +
                (scenario === 'lesson'
                  ? '\nLesson: ' +
                    JSON.stringify({
                      scope: 'project',
                      trigger: 'half cent rounding on discounts',
                      failure: 'rounding the total loses a cent',
                      check: 'compare the discount before and after rounding',
                    })
                  : ''),
        )
    }
  } else if (session.sandbox === 'workspace-write') {
    if (correcting) {
      assert.equal(session.threadId, engineer)
      assert.ok(prompt.includes(finding))
    }
    if (correcting && scenario === 'progress')
      writeFileSync('bands', String(Number(readFileSync('bands', 'utf8')) + 1))
    if (calendar)
      writeFileSync(
        'date.mjs',
        correcting
          ? 'export const dateLabel = s => s.slice(-2)'
          : 'export const dateLabel = s => String(new Date(s).getDate()).padStart(2,"0")',
      )
    const previous = readFileSync('price.mjs', 'utf8').trim()
    const formula =
      correcting && scenario !== 'stall' ? 'c - Math.round(c / 10)' : 'Math.round(c * 0.9)'
    const next = 'export const price = c => ' + formula
    writeFileSync('price.mjs', next + '\n')
    event('item/completed', {
      item: {
        type: 'fileChange',
        id: 'edit',
        status: 'completed',
        changes: [
          {
            path: 'price.mjs',
            kind: { type: 'update' },
            diff: '@@ -1 +1 @@\n-' + previous + '\n+' + next,
          },
        ],
      },
    })
    assert.equal(run('node --test ordinary.test.mjs'), 0)
    if (correcting && scenario !== 'stall') assert.equal(run('node --test boundary.test.mjs'), 0)
    report('Ten dollars expected nine, observed nine.')
  } else report('Read only.')
  for (let i = 0; i < 2; i++) event('turn/completed', { turn: { id: turnId, status: 'completed' } })
})
