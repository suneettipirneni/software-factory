// The first signed-in Codex turn gets no instruction to reproduce, test or
// post in Team. --follow-up adds a second turn that explicitly requests a
// boundary check and a finding to verify the original result survives.
const { chromium, expect } = require('@playwright/test')
const {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
  readdirSync,
} = require('node:fs')
const { execFileSync } = require('node:child_process')
const { DatabaseSync } = require('node:sqlite')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const assert = require('node:assert/strict')
const root = mkdtempSync(join(tmpdir(), 'factory-initiative-'))
const repo = join(root, 'checkout')
mkdirSync(repo)
const base = resolve(process.env.FACTORY_EVIDENCE || root)
mkdirSync(base, { recursive: true })
const out = mkdtempSync(join(base, 'initiative-'))
console.log('Evidence', out)
const journal = join(out, 'JOURNAL.md')
writeFileSync(journal, '# Independent checkout repair · ' + new Date().toISOString() + '\n\n')
const log = (s) => {
  console.log(s)
  appendFileSync(journal, s + '\n\n')
}
const suite = `import {test} from 'node:test'
import assert from 'node:assert/strict'
import {netCents} from './ledger.mjs'
test('discount cannot create debt',()=>assert.equal(netCents(40,60),0))
test('regular discounts still apply',()=>assert.equal(netCents(80,60),20))
`
writeFileSync(
  join(repo, 'ledger.mjs'),
  'export const netCents = (price,discount)=>price-discount\n',
)
writeFileSync(join(repo, 'ledger.test.mjs'), suite)
const db = join(root, 'journal.sqlite')
process.env.FACTORY_DB = db
process.env.FACTORY_PROJECTS = ''
let server, browser, p
async function shot(name, caption) {
  await p.screenshot({ path: join(out, name + '.png') })
  log('[' + caption + '](' + name + '.png)')
}
async function run() {
  server = await require('../server/service.ts').startFactory(repo, 0, resolve('dist'), 'codex')
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  p = await browser.newPage({ viewport: { width: 1410, height: 900 }, reducedMotion: 'reduce' })
  await p.goto(server.url)
  const label = (name) => p.getByLabel(name, { exact: true })
  await label('New session').first().click()
  await label('Session title').fill('Checkout discounts')
  const prompt =
    'Fix netCents so a discount cannot make a checkout total negative. Only edit ledger.mjs. Stay local, no network, commits or delegation.'
  await label('Instructions').fill(prompt)
  await label('Access').click()
  await p.getByRole('option', { name: 'Workspace write' }).click()
  await shot('01-request', prompt)
  await p.getByRole('button', { name: 'Run with Codex' }).click()
  await p.locator('.inspector .log .tool').first().waitFor({ timeout: 60000 })
  await shot('02-investigate', 'Agent investigation')
  await label('Send to Codex').waitFor({ timeout: 150000 })
  await shot('03-result', 'Completed response')
  await p.getByTitle('Session actions').click()
  await p.getByText('Open team thread', { exact: true }).click()
  await p.locator('.team-message').first().waitFor()
  await shot('04-team', 'Local Team thread')
  const store = new DatabaseSync(db, { readOnly: true })
  const jobs = store.prepare('select access,outcome from jobs').all()
  const events = store
    .prepare('select body from events order by seq')
    .all()
    .map((r) => JSON.parse(r.body))
  store.close()
  assert.equal(jobs.length, 1)
  assert.equal(jobs[0].outcome, 'completed')
  assert.equal(jobs[0].access, 'workspace-write')
  const notes = events.filter((e) => e.type === 'team.update')
  const final = events
    .findLast((e) => e.type === 'item.completed' && e.item.type === 'agent_message')
    ?.item.text?.trim()
  assert.ok(final, 'Missing final agent message')
  const result = p.getByRole('button', { name: 'Session result', exact: true })
  if (notes.some((n) => n.update.body.trim() === final)) {
    await expect(result).toHaveCount(0)
  } else {
    await expect(result).toHaveAttribute('aria-expanded', 'false')
    await result.click()
    await expect(result).toHaveAttribute('aria-expanded', 'true')
    await expect(p.locator('.team-message [data-slot="collapsible-content"]')).toContainText(/\S/)
    await shot('05-result', 'Distinct final answer attached to the Team update')
  }
  const commands = events.filter(
    (e) => e.type === 'item.completed' && e.item.type === 'command_execution',
  )
  const checks = commands.filter((e) => /node\b.*--test/.test(e.item.command))
  const edit = events.find((e) => e.type === 'item.completed' && e.item.type === 'file_change')
  writeFileSync(
    join(out, 'timeline.json'),
    JSON.stringify(
      events.map(({ seq, timestamp, type, item, update }) => ({
        seq,
        timestamp,
        type,
        kind: update?.kind ?? item?.type,
        exit: item?.exit_code,
      })),
      null,
      2,
    ),
  )
  log(
    'One job. ' +
      notes.length +
      ' Team updates. ' +
      checks.length +
      ' suite invocations. ' +
      events.filter((e) => e.type === 'agent_message.delta').length +
      ' streamed text updates. [Timeline](timeline.json)',
  )
  assert.equal(readFileSync(join(repo, 'ledger.test.mjs'), 'utf8'), suite)
  assert.deepEqual(readdirSync(repo).sort(), ['ledger.mjs', 'ledger.test.mjs'])
  execFileSync(process.execPath, ['--test', 'ledger.test.mjs'], { cwd: repo, timeout: 10000 })
  assert.ok(
    edit && checks.some((c) => c.seq < edit.seq && c.item.exit_code === 1),
    'Missing observed failure before patch',
  )
  assert.ok(
    checks.some((c) => c.seq > edit.seq && c.item.exit_code === 0),
    'Missing verification after patch',
  )
  assert.ok(
    notes.some((n) => n.seq < edit.seq && n.update.kind === 'finding'),
    'No early Team finding',
  )
  assert.ok(
    notes.some((n) => n.seq > checks.at(-1).seq && n.update.kind === 'handoff'),
    'No post-check handoff',
  )
  log(
    'Failed before the edit, passed after it. Original tests intact. Independent rerun passed. Team saw the finding before the change and the handoff after verification.',
  )
  if (process.argv.includes('--follow-up')) {
    const first = notes.at(-1).update
    const content = (note) =>
      p.locator('[data-message-id="team-update-' + note.id + '"] [data-slot="collapsible-content"]')
    const before = await content(first).innerText()
    const code = 'SF-' + first.source
    await p.getByRole('button', { name: 'Open ' + code, exact: true }).click()
    const prompt =
      'Check netCents(125,125) and netCents(125,124) with a local command. Do not edit files or use the network. Post a short finding in Team with the two results, then explain the boundary in your final answer.'
    await label('Message').fill(prompt)
    await label('Send to Codex').click()
    await expect(p.locator('.inspector .log')).toContainText(prompt)
    await expect(p.locator('.inspector .status')).toHaveText('In review', { timeout: 150000 })
    await shot('06-follow-up', 'Follow-up verification in the original session')
    const read = new DatabaseSync(db, { readOnly: true })
    const runs = read.prepare('select outcome from jobs').all()
    const follow = read
      .prepare('select body from events order by seq')
      .all()
      .map((r) => JSON.parse(r.body))
      .filter((e) => e.type === 'team.update' && e.update.job !== first.job)
      .at(-1)?.update
    read.close()
    assert.deepEqual(
      runs.map((r) => r.outcome),
      ['completed', 'completed'],
    )
    assert.equal(follow?.source, first.source)
    assert.equal(follow?.repo, first.repo)
    await p.reload()
    await p.getByTitle('Sessions', { exact: true }).click()
    await p.getByText('Checkout discounts', { exact: true }).first().click()
    await p.getByTitle('Session actions').click()
    await p.getByText('Open team thread', { exact: true }).click()
    await expect(result).toHaveCount(2)
    for (const note of [first, follow]) {
      await p
        .locator('[data-message-id="team-update-' + note.id + '"]')
        .getByRole('button', { name: 'Session result', exact: true })
        .click()
      await expect(content(note)).toContainText(/\S/)
    }
    assert.equal(await content(first).innerText(), before)
    assert.notEqual(await content(follow).innerText(), before)
    await shot('07-reloaded', 'Both answers attached to their own updates after reload')
    log(
      'Two completed jobs in one session. The original answer was unchanged after resume and reload.',
    )
  }
}
run()
  .catch(async (e) => {
    log('Failure · ' + e.message.slice(0, 400))
    await p?.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    process.exitCode = 1
  })
  .finally(async () => {
    await browser?.close()
    server?.close()
    require('./workflow-report.cjs')(out)
  })
