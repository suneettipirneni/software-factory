import { parseTranscript } from '../src/transcript/parse.ts'
import { codexStream } from '../src/transcript/stream.ts'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { resolve } from 'node:path'
import test from 'node:test'
import { launch } from '../server/harness.ts'

test(
  'work policy and private check feedback reach new and resumed work only',
  { timeout: 15000 },
  async (t) => {
    for (const mode of ['start', 'resume', 'goal', 'side']) {
      const job = launch(
        '.',
        {
          prompt: 'Verify harness policy',
          access: mode === 'start' ? 'workspace-write' : 'read-only',
          effort: 'medium',
          origin: { repo: 'ledger', reporter: 'Builder', source: 1 },
          thread: mode === 'resume' ? crypto.randomUUID() : undefined,
          side: mode === 'side',
        },
        resolve('tests/fixtures/codex'),
        { id: crypto.randomUUID(), record() {}, workSession: mode !== 'goal' },
      )
      t.after(() => {
        if (!job.done) job.stop()
      })
      while (!job.done) await once(job.updates, 'update')
      assert.equal(job.outcome, 'completed')
      const lines = job.events.join('')
      const notes = job.events.filter((line) => JSON.parse(line).type === 'team.update')
      assert.equal(notes.length, mode === 'side' ? 0 : 1)
      assert.doesNotMatch(notes.join(''), /suite failed|standalone commands/)
      if (mode === 'goal' || mode === 'side') {
        assert.match(lines, /No policy/)
        assert.doesNotMatch(lines, /suite failed|standalone commands/)
      } else {
        assert.match(lines, /standalone commands/)
        assert.match(
          lines,
          mode === 'start' ? /isolate and fix the cause/ : /Stay read-only. Isolate/,
        )
      }
    }
  },
)

test('a write gets at most one verification pass on the same job and unresolved evidence remains visible', async (t) => {
  for (const [name, turns, unconfirmed] of [
    ['normal', 2, false],
    ['already checked', 1, false],
    ['already checked plan', 2, false],
    ['already checked open plan', 2, true],
    ['unresolved', 2, true],
    ['blocked', 1, true],
    ['skip tests', 1, true],
    ['queued', 1, true],
    ['browser', 1, true],
  ] as const) {
    const job = launch(
      '.',
      {
        prompt: 'Depth fixture ' + name,
        browser:
          name === 'browser'
            ? { id: crypto.randomUUID(), controlId: crypto.randomUUID() }
            : undefined,
        access: 'workspace-write',
        effort: 'medium',
        origin: { repo: 'ledger', reporter: 'Builder', source: 1 },
      },
      resolve('tests/fixtures/codex'),
      {
        id: crypto.randomUUID(),
        record() {},
        interactive: name !== 'queued',
        workSession: true,
        limits: { total: 3500 },
      },
    )
    t.after(() => {
      if (!job.done) job.stop()
    })
    while (!job.done) await once(job.updates, 'update')
    const records = job.events.map((line) => JSON.parse(line))
    assert.equal(job.outcome, 'completed', name)
    assert.equal(records.filter((e) => e.type === 'turn.started').length, turns, name)
    assert.equal(records.filter((e) => e.type === 'turn.completed').length, 1)
    assert.equal(records.filter((e) => e.type === 'thread.started').length, 1)
    assert.equal(records.at(-1).verification, unconfirmed ? 'unconfirmed' : undefined, name)
    assert.equal(records.filter((e) => e.verification === 'checking').length, turns - 1, name)
    const stored = parseTranscript(job.events.join('\n')).entries
    const gap = unconfirmed ? (name.includes('plan') ? 'plan' : 'unchecked') : undefined
    assert.equal(records.at(-1).verificationGap, gap, name)
    assert.equal(stored.at(-1)?.verificationGap, gap, name)
    let liveGap: string | undefined
    let live: string[] = []
    const stream = codexStream((entries) => {
      liveGap = entries.at(-1)?.verificationGap
      live = entries.map((e) => e.text)
    })
    for (const line of job.events) stream.write(line)
    await stream.close()
    assert.equal(liveGap, gap, name)
    for (const texts of [stored.map((e) => e.text), live]) {
      assert.equal(
        texts.filter((text) => text.startsWith('Checking the latest changes')).length,
        turns - 1,
      )
      assert.equal(
        texts.some((text) => text.startsWith('Behavioral verification incomplete')),
        unconfirmed,
      )
    }
    if (turns === 2) assert.equal(records.at(-2).item.text, 'Checked boundaries.')
  }
})

test(
  'only an active goal Builder can publish the same milestone receipt once',
  { timeout: 12000 },
  async (t) => {
    for (const role of ['Builder', 'Tester']) {
      const job = launch(
        '.',
        {
          prompt: 'Verify goal milestones',
          teamParents: [],
          goalTool: role === 'Builder' ? 'milestones' : undefined,
          origin: { source: 147, reporter: role, repo: 'ledger' },
          access: 'read-only',
          effort: 'medium',
        },
        resolve('tests/fixtures/codex'),
        { ephemeral: true, id: crypto.randomUUID(), record() {} },
      )
      t.after(() => {
        if (!job.done) job.stop()
      })
      while (!job.done) await once(job.updates, 'update')
      assert.equal(job.outcome, 'completed')
      const plans = job.events.map((line) => JSON.parse(line)).filter((e) => e.type === 'plan')
      assert.equal(plans.length, role === 'Builder' ? 1 : 0)
      if (role === 'Builder') {
        assert.equal(plans[0].source, 'factory_plan')
        assert.deepEqual(
          plans[0].steps.map((s: { status: string }) => s.status),
          ['completed', 'inProgress'],
        )
      }
    }
  },
)

test(
  'only Lead receives private observation guidance in the Team tool result',
  { timeout: 12000 },
  async (t) => {
    for (const goalTool of ['baseline', undefined] as const) {
      const job = launch(
        '.',
        {
          prompt: 'Verify baseline receipt',
          teamParents: [],
          goalTool,
          origin: { source: 147, reporter: 'Lead', repo: 'ledger' },
          access: 'read-only',
          effort: 'medium',
        },
        resolve('tests/fixtures/codex'),
        { ephemeral: true, id: crypto.randomUUID(), record() {} },
      )
      t.after(() => {
        if (!job.done) job.stop()
      })
      while (!job.done) await once(job.updates, 'update')
      assert.equal(job.outcome, 'completed')
      const items = job.events.map((line) => JSON.parse(line))
      const receipt = items.find((e) => e.item?.id === 'response')?.item.text
      assert.equal(receipt.includes('#1 (inspection)'), goalTool === 'baseline')
      assert.doesNotMatch(receipt, /subtotal/)
      const notes = items.filter((e) => e.type === 'team.update')
      assert.equal(notes.length, 1)
      assert.doesNotMatch(JSON.stringify(notes), /inspection|subtotal|baseline check/)
    }
  },
)
