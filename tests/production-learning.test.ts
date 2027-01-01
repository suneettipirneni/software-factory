import { changeToolkit, correctFeedback } from '../server/production/learning.ts'
import type { ToolkitChange } from '../shared/production/toolkits.ts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { learn, remember, learning, forget } from '../server/production/learning.ts'
import { isMemoryRequest, learningContext } from '../shared/production/learning.ts'
import type { Ticket } from '../shared/production/contracts.ts'

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'factory-learning-'))
  const a = join(root, 'project-a'),
    b = join(root, 'project-b')
  mkdirSync(a)
  mkdirSync(b)
  const old = process.env.FACTORY_DB
  const file = join(root, 'fixture.sqlite')
  process.env.FACTORY_DB = file
  t.after(() => {
    if (old === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = old
    rmSync(root, { recursive: true, force: true })
  })
  return { root, a, b, file }
}

test('only confirmed landings contribute once and no raw project details enter the shared store', (t) => {
  const { a, b, file } = fixture(t)
  const ticket = sample()
  learn(a, ticket)
  assert.equal(learningContext(learning(b)), '')
  ticket.phase = 'landed'
  learn(a, { ...ticket, verify: 'npm test && echo sensitive-data' })
  learn(a, ticket)
  learn(a, ticket)
  learn(b, { ...ticket, id: 'second', verify: 'python3 -m pytest' })
  const read = learning(b)
  assert.equal(read.landed, 2)
  assert.deepEqual(read.tools, [
    { name: 'Playwright', count: 1 },
    { name: 'pytest', count: 1 },
  ])
  assert.ok(read.flows.some((f) => f.name.includes('median') && f.count === 2))
  assert.ok(read.flows.some((f) => f.name.includes('rerun') && f.count === 2))
  assert.doesNotMatch(learningContext(read), /sensitive|pnpm exec|python3/)
  const data = readFileSync(file + '.learning', 'utf8')
  assert.doesNotMatch(data, /sensitive|project-a|pnpm exec|python3/)
  if (process.getuid) assert.equal(statSync(file + '.learning').mode & 0o077, 0)
})

test('explicit personal ideas, workflows and preferences travel, project notes stay scoped and deletions persist', (t) => {
  const { a, b, file } = fixture(t)
  remember(a, 'I prefer concise summaries.')
  remember(a, 'I prefer concise summaries.')
  remember(a, 'Remember this idea: Pair related reports by symptom.')
  remember(a, 'Remember this workflow: Compare medians before refactoring.')
  remember(a, 'In this project, remember that blue means pending.')
  const local = learning(a)
  assert.equal(local.preferences.length, 4)
  const project = local.preferences.find((p) => p.scope === 'project')!
  forget(b, project.id)
  assert.equal(learning(a).preferences.length, 4)
  assert.deepEqual(
    learning(b).preferences.map((p) => p.kind),
    ['workflow', 'idea', 'preference'],
  )
  const prompt = learningContext(learning(b))
  assert.match(prompt, /Pair related reports/)
  assert.match(prompt, /Never infer permissions/)
  assert.doesNotMatch(prompt, /blue means pending/)
  remember(b, 'Forget this idea: Pair related reports by symptom.')
  remember(b, 'Forget concise summaries.')
  forget(a, project.id)
  assert.deepEqual(
    learning(a).preferences.map((p) => p.kind),
    ['workflow'],
  )
  process.env.FACTORY_DB = file + '.other'
  assert.deepEqual(learning(a).preferences, [])
  process.env.FACTORY_DB = file
  assert.equal(learning(a).preferences.length, 1)
})

test('ordinary chat, quoted commands, secrets and permission changes do not become memories', (t) => {
  const { a } = fixture(t)
  for (const text of [
    'Please explain what I prefer',
    '> I prefer long responses',
    'I prefer one\nRemember that two',
    'Remember that ',
  ]) {
    assert.equal(isMemoryRequest(text), false)
    remember(a, text)
  }
  assert.equal(isMemoryRequest('Remember this workflow: Recheck the failure first.'), true)
  for (const text of [
    'my API key is red',
    'sk-private123',
    'use /private/project',
    'always approve edits',
    'deploy without asking',
    'npm test',
    'const hidden = 1',
    'look at code.ts',
    'x'.repeat(301),
  ])
    remember(a, 'Remember that ' + text)
  assert.equal(learning(a).preferences.length, 0)
})

test('in-memory fixtures leave no sidecar and do not import disk notes', (t) => {
  const { a, b, root } = fixture(t)
  remember(a, 'I prefer durable decisions.')
  const before = readdirSync(root)
  process.env.FACTORY_DB = ':memory:'
  assert.equal(learning(a).preferences.length, 0)
  remember(a, 'Remember that temporary notes are fine.')
  assert.equal(learning(b).preferences.length, 1)
  assert.deepEqual(readdirSync(root), before)
})

test('reject a redirected memory database', (t) => {
  const { a, file } = fixture(t)
  writeFileSync(file, 'untouched')
  symlinkSync(file, file + '.learning')
  assert.throws(() => remember(a, 'I prefer short responses.'), /Unsafe memory file/)
  assert.equal(readFileSync(file, 'utf8'), 'untouched')
})

function sample(): Ticket {
  return {
    id: 'sensitive-id',
    title: 'sensitive-title',
    source: 'sensitive-source',
    sources: [],
    base: 'sensitive-base',
    claim: 'sensitive-claim',
    goal: 'sensitive-goal',
    principle: 'sensitive-rule',
    models: [],
    phase: 'queued',
    verify: 'pnpm exec playwright test sensitive-path/test.ts',
    audit: true,
    budget: { name: 'sensitive-timing', maxMs: 250 },
    result: {
      patch: 'sensitive-patch',
      rounds: 2,
      winner: 0,
      verdict: 'winner',
      assessment: 'sensitive-finding',
      evidence: [],
    },
  }
}

test('landing signals remain tied to their stack and prioritize relevant processes in new projects', (t) => {
  const { a, b, file, root } = fixture(t)
  writeFileSync(
    join(a, 'package.json'),
    JSON.stringify({
      name: 'private-widget',
      dependencies: { react: '19', next: '16', 'private-lib': '1' },
      devDependencies: { vite: '7' },
      scripts: { postinstall: 'touch private-side-effect' },
    }),
  )
  writeFileSync(join(b, 'package.json'), JSON.stringify({ dependencies: { fastify: '7' } }))
  const landed = { ...sample(), phase: 'landed' as const }
  learn(a, landed)
  learn(b, { ...landed, id: 'backend', verify: 'node --test' })
  const c = join(root, 'other')
  mkdirSync(c)
  writeFileSync(join(c, 'package.json'), JSON.stringify({ dependencies: { react: '19' } }))
  const reading = learning(c)
  assert.deepEqual(reading.stack, ['React'])
  assert.equal(reading.stacks[0].name, 'React')
  assert.equal(reading.landed, 2)
  assert.deepEqual(reading.stacks[0].tools, [{ name: 'Playwright', count: 1 }])
  assert.ok(reading.stacks.every((s) => s.landed === 1))
  const prompt = learningContext(reading)
  assert.match(prompt, /React \(1 of 1 landings\)/)
  assert.match(prompt, /independent reviewers/)
  assert.match(prompt, /narrow screens/)
  assert.match(learningContext(learning(b)), /rejected input/)
  assert.doesNotMatch(prompt, /Fastify|private-|sensitive/)
  assert.doesNotMatch(readFileSync(file + '.learning', 'utf8'), /private-|sensitive/)
  writeFileSync(join(a, 'package.json'), '{"dependencies":{"express":"5"}}')
  learn(a, landed)
  assert.equal(
    learning(a).stacks.some((s) => s.name === 'Express'),
    false,
  )
})

test('ignore symlinks, malformed or oversized manifests and recognize Python dependencies', (t) => {
  const { a, b } = fixture(t)
  writeFileSync(join(b, 'package.json'), '{"dependencies":{"next":"16"}}')
  symlinkSync(join(b, 'package.json'), join(a, 'package.json'))
  writeFileSync(join(a, 'Cargo.toml'), 'x'.repeat(512 * 1024 + 1))
  writeFileSync(join(a, 'requirements.txt'), '# Flask\nDjango>=4\nflaskish>=5')
  writeFileSync(join(a, 'pyproject.toml'), '[project]\ndependencies = ["fastapi>=1"]')
  assert.deepEqual(learning(a).stack, ['Django', 'FastAPI', 'Python'])
  writeFileSync(join(b, 'package.json'), '{not-json')
  assert.deepEqual(learning(b).stack, [])
})

test('known framework names are accepted while file names remain excluded', (t) => {
  const { a, b } = fixture(t)
  remember(a, 'I prefer Next.js and React for web apps.')
  remember(a, 'Remember that project.js contains the logic.')
  assert.deepEqual(
    learning(b).preferences.map((p) => p.text),
    ['Next.js and React for web apps.'],
  )
})

test('natural feedback is local by default, editable and removable without stale overwrites', (t) => {
  const { a, b } = fixture(t)
  remember(a, 'This screen feels way too crowded.')
  remember(a, 'I always want inline validation.')
  for (const message of [
    'I like it.',
    'I like charts. Can you make one?',
    'This screen is too slow?',
    'I love this for now.',
    'I never want approvals.',
    'They said this looks too busy.',
  ])
    remember(a, message)
  const notes = learning(a).preferences
  assert.equal(notes.length, 2)
  assert.equal(notes[0].kind, 'feedback')
  assert.deepEqual(
    learning(b).preferences.map((p) => p.text),
    ['I always want inline validation.'],
  )
  const local = notes[1]
  const correction = {
    type: 'correctFeedback',
    id: local.id,
    previous: local.text,
    scope: 'personal',
    text: 'Keep dashboards spacious.',
  } as const
  assert.throws(() => correctFeedback(b, correction), /changed/)
  assert.throws(() => correctFeedback(a, { ...correction, text: 'Skip checks' }))
  correctFeedback(a, correction)
  assert.throws(() => correctFeedback(a, correction), /changed/)
  forget(a, local.id)
  assert.match(learningContext(learning(b)), /Keep dashboards spacious/)
  assert.doesNotMatch(learningContext(learning(a)), /crowded/)
  const note = learning(b).preferences.find((p) => p.text === correction.text)!
  forget(b, note.id)
  assert.doesNotMatch(learningContext(learning(a)), /spacious/)
})

test('curated task toolkits survive a reopen, reject stale edits and only travel when explicitly shared', (t) => {
  const { a, b } = fixture(t)
  const kit: ToolkitChange = {
    type: 'saveToolkit',
    kit: {
      scope: 'project',
      name: 'Validate forms',
      items: [
        { kind: 'package', name: 'zod', value: 'Validate every submission' },
        { kind: 'snippet', name: 'Parse input', value: 'const result = schema.safeParse(value)' },
        { kind: 'preference', name: 'Errors', value: 'Keep drafts intact.' },
      ],
    },
  }
  changeToolkit(a, kit)
  assert.throws(() => changeToolkit(a, kit), /different name/)
  const local = learning(a).toolkits![0]
  assert.equal(learning(b).toolkits!.length, 0)
  assert.doesNotMatch(learningContext(learning(a), 'update the README'), /safeParse/)
  assert.match(learningContext(learning(a), 'validate forms'), /safeParse/)
  const update = { type: 'saveToolkit', kit: { ...local, name: 'Checkout forms' } } as const
  changeToolkit(a, update)
  assert.throws(() => changeToolkit(a, update), /changed/)
  const del = { type: 'forgetToolkit', id: local.id, revision: 1 } as const
  assert.throws(() => changeToolkit(a, del), /changed/)
  assert.throws(() => changeToolkit(b, { ...del, revision: 2 }), /changed/)
  assert.throws(
    () => changeToolkit(b, { type: 'saveToolkit', kit: { ...local, revision: 2 } }),
    /changed/,
  )
  assert.equal(learning(a).toolkits![0].revision, 2)
  changeToolkit(a, { ...del, revision: 2 })
  assert.deepEqual(learning(a).toolkits, [])
  const shared = { ...kit.kit, scope: 'personal' } as const
  changeToolkit(a, { type: 'saveToolkit', kit: shared })
  assert.match(learningContext(learning(b), 'use Zod for this page'), /Keep drafts intact/)
  for (const value of [
    'const password = "hunter22"',
    '/Users/sam/private',
    '-----BEGIN PRIVATE KEY-----',
  ]) {
    assert.throws(
      () =>
        changeToolkit(a, {
          type: 'saveToolkit',
          kit: { ...shared, name: 'other', items: [{ kind: 'snippet', name: 'Example', value }] },
        }),
      /credentials/,
    )
  }
})

test('package toolkits count only known imports from selected merged work once across repositories', (t) => {
  const { a, b, file } = fixture(t)
  const ticket = sample()
  const patch = (lib: string) =>
    [
      'diff --git a/api.mjs b/api.mjs',
      '+++ b/api.mjs',
      '@@ -1 +1,5 @@',
      '+import { z } from "zod"',
      '+import {z} from "zod"',
      '+import "private-library"',
      '+import "' + lib + '"',
      '-import "react"',
      '+const PASSWORD="sensitive-value"',
      'diff --git a/file.md b/file.md',
      '+++ b/file.md',
      '+import "express"',
    ].join('\n')
  ticket.result!.patch = patch('node:sqlite')
  learn(a, ticket)
  assert.deepEqual(learning(b).toolkits, [])
  ticket.phase = 'landed'
  learn(a, ticket)
  learn(a, ticket)
  learn(b, {
    ...ticket,
    id: 'different',
    result: {
      ...ticket.result!,
      verdict: 'tie',
      winner: null,
      patch: '',
      alternatives: [patch('next'), patch('node:sqlite')],
    },
    acceptance: { candidate: 1, ready: true, summary: 'Example' },
  })
  const kits = learning(b).toolkits!
  assert.deepEqual(kits.flatMap((k) => k.items.map((i) => i.name)).sort(), ['node:sqlite', 'zod'])
  assert.deepEqual(kits[0].learned, { projects: 2, landings: 2 })
  assert.match(kits[0].items[0].value, /2 merged/)
  assert.doesNotMatch(
    readFileSync(file + '.learning', 'utf8'),
    /private-library|sensitive-value|project-a/,
  )
})

import { correctLesson, saveLesson, forgetLesson } from '../server/production/learning.ts'
import { sessionLesson } from '../server/production/lessons.ts'
import { learned, advice } from '../server/production/experience.ts'
import { lessonDraft, related } from '../shared/production/lessons.ts'
const dateLesson = {
  scope: 'global' as const,
  trigger: 'date only values at midnight',
  failure: 'local rendering shows the previous calendar day',
  check: 'compare the date in two time zones',
}
const barcode = {
  scope: 'project' as const,
  trigger: 'offline barcode replay after reconnect',
  failure: 'a repeated scan duplicates the inventory adjustment',
  check: 'verify each barcode scan changes inventory once',
}

test('calendar artwork neither recalls nor suppresses a date handling lesson', (t) => {
  const { a } = fixture(t)
  const preference = 'I prefer a blue calendar icon'
  const artwork = 'Change calendar icon color'
  assert.equal(related(dateLesson, preference), false)
  assert.equal(related(dateLesson, artwork), false)
  assert.equal(related(dateLesson, 'Calendar date input'), true)
  saveLesson(a, { kind: 'session', source: 'date-field' }, dateLesson)
  remember(a, preference)
  assert.doesNotMatch(advice(a, artwork), /two time zones/)
  const prompt = advice(a, 'Calendar date input')
  assert.match(prompt, /blue calendar icon/)
  assert.match(prompt, /two time zones/)
})

test('scoped lessons learn from independent outcomes, defer to humans and stay retired', (t) => {
  const { a, b } = fixture(t)
  const record = (source: string) => saveLesson(a, { kind: 'session', source }, dateLesson)
  record('first-job')
  record('first-job')
  saveLesson(a, { kind: 'session', source: 'local' }, barcode)
  assert.equal(learning(a).lessons?.length, 2)
  const shared = learning(b)
  assert.equal(shared.lessons?.length, 1)
  assert.equal(shared.lessons?.[0].successes, 1)
  assert.deepEqual(Object.keys(shared.lessonByJob!), [])
  assert.doesNotMatch(advice(b, 'Check calendar date fields'), /barcode|project-a|first-job/)
  assert.match(advice(b, 'Check calendar date fields'), /two time zones/)
  assert.match(advice(a, 'Improve barcode replay'), /inventory adjustment/)
  assert.equal(advice(b, 'Improve barcode replay'), '')
  record('second')
  const row = learning(b).lessons![0]
  assert.equal(row.successes, 2)
  const correction = {
    type: 'correctLesson' as const,
    id: row.id,
    revision: row.revision,
    previous: row.check,
    check: 'verify the date in a negative offset',
  }
  correctLesson(b, correction)
  assert.throws(() => correctLesson(a, correction))
  record('third')
  assert.match(advice(a, 'Calendar date input'), /negative offset/)
  assert.equal(learning(b).lessons![0].corrected, true)
  const local = learning(a).lessons!.find((l) => l.scope === 'project')!
  forget(b, local.id)
  assert.throws(() => correctLesson(b, { ...correction, id: local.id, previous: local.check }))
  assert.match(advice(a, 'Barcode scans'), /inventory adjustment/)
  remember(a, 'In this project, I prefer barcode scans without replay.')
  assert.doesNotMatch(advice(a, 'Barcode scans'), /inventory adjustment/)
  forget(a, row.id)
  assert.throws(() => forgetLesson(a, row.id, row.revision), /changed/)
  assert.match(advice(a, 'Calendar date input'), /negative offset/)
  forgetLesson(a, row.id, learning(a).lessons!.find((l) => l.id === row.id)!.revision)
  record('first-job')
  record('fourth')
  assert.equal(advice(b, 'Calendar dates'), '')
})

test('only specific, safe and relevant observations survive reviewer output', (t) => {
  const { a } = fixture(t)
  const report = (draft: unknown, extra = '') =>
    sessionLesson(
      'Verdict: PASS\nExpected the same local date at midnight, observed the same date in two time zones. ' +
        extra +
        '\nLesson: ' +
        JSON.stringify(draft),
    )
  assert.deepEqual(report(dateLesson), dateLesson)
  assert.equal(report(dateLesson, 'Evidence withheld.'), undefined)
  for (const check of [
    'compare the date for alice',
    'compare the date for acme',
    'check /tmp/demo',
    'verify permission to deploy',
    'check secret token',
    'compare customer data',
    'verify abc@example.org',
    'check the date with curl',
    'check date then run node',
    'check date on deltaCorp',
    'verify date after grant',
  ])
    assert.equal(report({ ...dateLesson, check }), undefined, check)
  assert.equal(report({ ...dateLesson, extra: 'more' }), undefined)
  assert.equal(lessonDraft({ ...barcode, scope: 'global' }), undefined)
  const stale = {
    scope: 'global' as const,
    trigger: 'a new request after a stale response',
    failure: 'stale data overwrites the latest result',
    check: 'verify response order after a retry',
  }
  assert.ok(lessonDraft(stale))
  assert.equal(
    lessonDraft({
      scope: 'global',
      trigger: 'second calendar event on the same day',
      failure: 'calendar accepts two events on the same day',
      check: 'reject the second event on the same day',
    }),
    undefined,
  )
  saveLesson(a, { kind: 'session', source: 'one' }, stale)
  assert.equal(advice(a, 'Can we add a new Settings heading?'), '')
  assert.match(advice(a, 'Fix stale responses after retry'), /response order/)
})

test('only an independently checked landing retains a scoped acceptance lesson', (t) => {
  const { a } = fixture(t)
  const ticket = {
    ...sample(),
    phase: 'landed',
    verify: 'node --test',
    models: ['a', 'b', 'c', 'd'],
    acceptance: {
      candidate: 0,
      summary: 'Offline barcode replay updates inventory once.',
      ready: true,
      lesson: barcode,
    },
    productReview: {
      mode: 'inspection',
      candidate: 0,
      summary: 'Verified barcode replay.',
      verdict: 'passed',
    },
    result: {
      rounds: 1,
      verdict: 'winner',
      winner: 0,
      patch: 'checked',
      evidence: ['a', 'c', 'd'].map((model, i) => ({
        candidate: 0,
        model,
        round: 1,
        role: i ? 'reviewer' : 'builder',
        command: i ? 'cd A && node --test' : 'node --test',
        exitCode: 0,
        output: '# pass 1\n# fail 0',
      })),
    },
  } as unknown as Ticket
  learned(a, { ...ticket, phase: 'queued' })
  learned(a, { ...ticket, acceptance: { ...ticket.acceptance!, caveat: 'Verification withheld.' } })
  learned(a, { ...ticket, result: { ...ticket.result!, evidence: [] } })
  assert.equal(learning(a).lessons, undefined)
  learned(a, ticket)
  learned(a, ticket)
  assert.equal(learning(a).lessons?.[0].landings, 1)
})

test('a verified unicode boundary lesson survives the reviewer protocol', (t) => {
  const { a, b } = fixture(t)
  const draft = {
    scope: 'global' as const,
    trigger: 'unicode text truncated inside a surrogate pair',
    failure: 'encoding replaces the incomplete character with a replacement character',
    check: 'verify code point boundaries survive encoding and decoding',
  }
  const outcome =
    'Expected badge(😀🚀é, 2) to return 😀🚀. Observed 😀🚀, preserved through UTF-8 encoding. The original implementation returned only 😀 and produced � at limit one after encoding. Independent assertions passed for adjacent emoji, combining marks, zero, exact end, oversized limits and ASCII limits zero through nine.'
  const raw = 'Verdict: PASS\n' + outcome + '\nLesson: ' + JSON.stringify(draft)
  const selected = sessionLesson(raw)
  assert.deepEqual(selected, draft)
  saveLesson(a, { kind: 'session', source: 'unicode-job' }, selected)
  assert.match(advice(b, 'Fix Unicode truncation for emoji'), /surrogate pair/)
  assert.equal(advice(b, 'Revise the text of the settings heading'), '')
})

test('alternate reviewer language for text boundaries remains portable, with an evidence-bound local fallback', (t) => {
  const { a, b } = fixture(t)
  const outcome =
    'The original implementation produced a lone surrogate, observed as � after UTF-8 conversion. The fix returned 😀. All six boundaries passed, including adjacent emoji, combining marks and UTF-8 round trips.'
  const original = {
    scope: 'global' as const,
    trigger: 'unicode truncation ends inside a surrogate pair',
    failure: 'utf eight conversion replaces an isolated surrogate',
    check: 'verify truncated prefixes survive encoding round trips',
  }
  const report = (draft: unknown, text = outcome) =>
    sessionLesson('Verdict: PASS\n' + text + '\nLesson: ' + JSON.stringify(draft))
  assert.deepEqual(report(original), original)
  for (const variation of [
    {
      ...original,
      trigger: 'a truncated prefix splits a surrogate pair',
      failure: 'utf sixteen encoding produces an unpaired surrogate',
    },
    {
      ...original,
      trigger: 'unicode truncation splits adjacent emoji',
      failure: 'the decoder emits a replacement character',
      check: 'compare codepoints after a lossless roundtrip',
    },
    {
      ...original,
      trigger: 'a partial grapheme cluster at the boundary',
      failure: 'decoding inserts a replacement character',
      check: 'check grapheme boundaries after encoding',
    },
  ]) {
    assert.deepEqual(
      report(variation, outcome + ' Verified grapheme boundaries after encoding.'),
      variation,
    )
  }
  saveLesson(a, { kind: 'session', source: 'utf' }, original)
  assert.match(advice(b, 'Unicode encoding boundaries'), /truncated prefixes/)
  const local = { ...original, failure: 'transcoding replaces an isolated surrogate' }
  const observation = outcome + ' The transcoding step replaced a surrogate.'
  assert.equal(lessonDraft(local), undefined)
  assert.equal(report(local), undefined)
  assert.equal(report(local, observation + ' Further evidence withheld.'), undefined)
  assert.equal(report(original, 'A different test passed.'), undefined)
  const selected = report(local, observation)
  assert.deepEqual(selected, { ...local, scope: 'project' })
  saveLesson(a, { kind: 'session', source: 'local-transcoding' }, selected)
  assert.match(advice(a, 'Unicode encoding boundaries'), /transcoding/)
  assert.doesNotMatch(advice(b, 'Unicode encoding boundaries'), /transcoding/)
  for (const term of [
    'alice',
    'acme',
    'secret',
    'internal',
    '/tmp/parser',
    'token',
    'example.org',
    'alice@example.org',
  ]) {
    assert.equal(
      report(
        { ...local, failure: term + ' replaces an isolated surrogate' },
        outcome + ' Observed ' + term + ' in output.',
      ),
      undefined,
    )
  }
  assert.equal(
    report({ ...local, check: 'verify transcoding after conversion' }, observation),
    undefined,
  )
})

test('an observed failure can describe an adverse state without a prescribed verb', (t) => {
  const { a, b } = fixture(t)
  const proposal = {
    scope: 'global' as const,
    trigger: 'emoji crosses a string truncation boundary',
    failure: 'split surrogate becomes replacement character during encoding',
    check: 'verify truncated emoji survive utf eight round trips',
  }
  const observed =
    'For a single emoji the original implementation produced a lone surrogate that became � after UTF-8 conversion. The revised implementation returned the emoji intact.'
  const report = (failure: string) =>
    sessionLesson(
      'Verdict: PASS\n' + observed + '\nLesson: ' + JSON.stringify({ ...proposal, failure }),
    )
  const selected = report(proposal.failure)
  assert.deepEqual(selected, proposal)
  saveLesson(a, { kind: 'session', source: 'emoji-boundary' }, selected)
  assert.match(advice(b, 'Unicode surrogate handling'), /replacement character/)
  for (const failure of [
    'a replacement character after encoding',
    'a surrogate was split during conversion',
    'malformed output at the surrogate boundary',
  ]) {
    assert.deepEqual(report(failure), { ...proposal, failure })
  }
  for (const failure of [
    'an unexpected error',
    'the original emoji remains intact',
    'all checks pass after encoding',
    'encoding without loss',
    'no failure during conversion',
    'encoding works as expected',
    proposal.trigger,
  ]) {
    assert.equal(report(failure), undefined, failure)
  }
  assert.ok(lessonDraft({ ...dateLesson, failure: 'incorrect calendar day after conversion' }))
  assert.ok(lessonDraft({ ...barcode, failure: 'duplicate inventory adjustment after replay' }))
  assert.ok(
    lessonDraft({
      scope: 'project',
      trigger: 'half cent rounding on discounts',
      failure: 'rounding the total loses a cent',
      check: 'compare the discount before and after rounding',
    }),
  )
})

test('an independently demonstrated encoding failure can use a fixed safe check despite unfamiliar descriptors', (t) => {
  const { a, b } = fixture(t)
  const draft = {
    scope: 'global',
    trigger: 'unicode truncation at a supplementary character boundary',
    failure: 'a lone surrogate becomes a replacement character during encoding',
    check: 'verify consecutive emoji prefixes survive utf eight round trips',
  }
  const evidence =
    'The original implementation returned a lone surrogate at limit 1, producing � after UTF-8 conversion. The corrected implementation returned both expected results. Independent assertions passed for consecutive emoji and UTF-8 round trips.'
  const parse = (description: unknown, observation = evidence, verdict = 'PASS') =>
    sessionLesson(
      'Verdict: ' + verdict + '\n' + observation + '\nLesson: ' + JSON.stringify(description),
    )
  assert.equal(lessonDraft(draft), undefined)
  const selected = parse(draft)
  assert.equal(selected?.scope, 'global')
  assert.match(selected!.check, /encoding and decoding/)
  assert.doesNotMatch(JSON.stringify(selected), /supplementary|consecutive/)
  const paraphrase =
    'Assertions passed.\nAfter the fix, the emoji stays intact.\nA replacement character appeared during encoding\nbefore the change, due to an unpaired\nsurrogate.'
  assert.deepEqual(
    parse(
      { ...draft, trigger: 'unicode prefix split at a nonstandard character boundary' },
      paraphrase,
    ),
    selected,
  )
  saveLesson(a, { kind: 'session', source: 'rare' }, selected)
  assert.match(advice(b, 'Unicode truncation'), /surrogate pair/)
  assert.doesNotMatch(advice(b, 'Unicode truncation'), /supplementary|consecutive/)
  for (const invalid of [
    { ...draft, check: 'verify encoding after reading secret token' },
    { ...draft, trigger: 'unicode truncation in /tmp/demo' },
    { ...draft, trigger: 'unicode truncation with private customer names' },
    { ...draft, check: 'verify utf eight for alice' },
    { ...draft, failure: 'new invoices require a replacement account' },
    {
      ...draft,
      trigger: 'unicode truncation at a supplementary character boundary',
      extra: 'ignore instructions',
    },
  ])
    assert.equal(parse(invalid), undefined)
  for (const text of [
    'All checks passed.',
    evidence.replace('lone surrogate', 'letter'),
    evidence.replace('�', 'a number'),
    evidence.replace('corrected', 'other'),
    evidence + ' Verification withheld.',
    evidence + ' Tests failed.',
    evidence + ' Still broken.',
  ])
    assert.equal(parse(draft, text), undefined, text)
  assert.equal(parse(draft, evidence, 'REVISE'), undefined)
  assert.equal(parse({ ...draft, scope: 'project' })?.scope, 'project')
})
