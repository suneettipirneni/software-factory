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
