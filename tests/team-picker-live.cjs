// Uses the local fixture unless explicitly launched with --signed-in (two read-only turns, three with --channel --queued --chain).
const { chromium, expect } = require('@playwright/test')
const { mkdirSync, mkdtempSync, writeFileSync, appendFileSync, readFileSync } = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const assert = require('node:assert/strict')
const signed = process.argv.includes('--signed-in')
const root = mkdtempSync(join(tmpdir(), 'factory-picker-'))
const repo = join(root, 'checkout')
mkdirSync(repo)
const base = resolve(process.env.FACTORY_EVIDENCE || root)
mkdirSync(base, { recursive: true })
const out = mkdtempSync(join(base, 'picker-'))
const file = join(repo, 'cart.mjs')
const code = 'export const payable = (price, discount) => price - discount\n'
writeFileSync(file, code)
process.env.FACTORY_DB = join(root, 'journal.sqlite')
process.env.FACTORY_PROJECTS = ''
let server, browser, page
const requests = []
const errors = []
const started = Date.now()
const journal = join(out, 'JOURNAL.md')
writeFileSync(
  journal,
  '# Team picker · ' +
    (signed ? 'Signed-in Codex' : 'Local fixture') +
    ' · ' +
    new Date().toISOString() +
    '\n\n',
)
console.log('Evidence', out)
function log(text) {
  const line = ((Date.now() - started) / 1000).toFixed(1) + 's · ' + text
  console.log(line)
  appendFileSync(journal, line + '\n\n')
}
const button = (name) => page.getByRole('button', { name, exact: true })
const answers = () => page.locator('[data-chat-receipt^="discussion-"]')
async function shot(name, caption) {
  await page.screenshot({ path: join(out, name + '.png') })
  log('[' + caption + '](' + name + '.png)')
}
async function boot() {
  server = await require('../server/service.ts').startFactory(
    repo,
    0,
    resolve('dist'),
    signed ? 'codex' : resolve('tests/fixtures/codex'),
  )
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) requests.push(r.postDataJSON())
  })
  await page.goto(server.url)
  await page.getByTitle('Team', { exact: true }).click()
}
function verifyJournal() {
  const db = new DatabaseSync(process.env.FACTORY_DB, { readOnly: true })
  try {
    const jobs = db.prepare('select id,thread,access,outcome from jobs order by rowid').all()
    assert.deepEqual(
      jobs.map((j) => j.id),
      requests.map((r) => r.requestId),
    )
    const first = db.prepare('select body from events where job=? and seq=0')
    for (const job of jobs) {
      assert.equal(job.access, 'read-only')
      assert.equal(job.outcome, 'completed')
      assert.equal(job.thread, null)
      const start = JSON.parse(first.get(job.id).body)
      assert.equal(start.type, 'thread.started')
      assert.equal(start.ephemeral, true)
      assert.equal(start.thread_id, undefined)
    }
    const posts = JSON.parse(db.prepare("select body from state where name='team'").get().body)
    return requests.map((r) => {
      const post = posts.find(
        (p) => p.id === 'discussion-' + r.session.handoff.discussion + '-' + r.requestId,
      )
      assert.equal(post?.author, r.origin.reporter)
      assert.ok(post.body.trim())
      return post.body
    })
  } finally {
    db.close()
  }
}
async function publicChat(editor) {
  const draft =
    'What does payable(200, 500) currently return in cart.mjs? Give just the number. No edits, delegation or network.'
  await editor.fill(draft)
  await expect(button('Send to Lead')).toBeVisible()
  await shot('01-channel', 'Channel send without a mention')
  await editor.press('Enter')
  await expect(page.locator('.team-typing')).toBeVisible()
  await shot('02-typing', 'Lead is responding')
  const queued = process.argv.includes('--queued')
  if (!queued) {
    await expect(answers()).toHaveCount(1, { timeout: 120000 })
    await expect(page.locator('.team-typing')).toHaveCount(0)
    await shot('03-answer', 'First answer in the channel')
    if (process.argv.includes('--recent')) {
      await button('Recent answers').click()
      const search = page.getByRole('combobox', { name: 'Recent answers' })
      await search.fill('payable')
      await expect(page.getByRole('option')).toHaveCount(1)
      await shot('03-recent', 'Found the original exchange in Recent answers')
      await search.press('Enter')
      await expect(editor).toBeFocused()
      assert.equal(requests.length, 1)
    } else if (!process.argv.includes('--continue'))
      await answers().first().getByTitle('Reply to thread').click()
  }
  await editor.fill(
    'What if we swap those two arguments? Give just the new number. No edits or network.',
  )
  await expect(button('Clear reply target')).toBeVisible()
  if (queued) await expect(button('Queue for Lead')).toBeVisible()
  await shot('03-context', 'Follow-up linked to Lead')
  await editor.press('Enter')
  if (queued) {
    await expect(page.getByText('Reply queued · Lead')).toBeVisible()
    assert.equal(requests.length, 1)
    await shot('03-queue', 'Follow-up sent before the first answer')
  }
  const chain = queued && process.argv.includes('--chain')
  const count = chain ? 3 : 2
  if (chain) {
    await expect(answers()).toHaveCount(1, { timeout: 120000 })
    await expect.poll(() => requests.length).toBe(2)
    await editor.fill(
      'And what is the second result minus the first result? Give only the number. No edits or network.',
    )
    await expect(button('Queue for Lead')).toBeVisible()
    await editor.press('Enter')
    await expect(page.getByText('Reply queued · Lead')).toBeVisible()
    await shot('03-third', 'Third question queued before the second answer')
  }
  await expect(answers()).toHaveCount(count, { timeout: 120000 })
  await page.evaluate(() => window.__factoryFlushWrites())
  const bodies = verifyJournal()
  assert.equal(requests.length, count)
  assert.ok(requests[1].prompt.includes('"replyTarget":true'))
  assert.ok(requests[1].prompt.includes(draft))
  assert.ok(requests[1].prompt.includes('swap those two'))
  if (signed) {
    assert.match(bodies[0], /[-−]300/)
    assert.match(bodies[1], /(?<![-−0-9])300(?![0-9])/)
  }
  if (chain) {
    assert.ok(requests[2].prompt.includes('swap those two'))
    for (const body of bodies.slice(0, 2))
      assert.ok(requests[2].prompt.includes(JSON.stringify(body)))
    if (signed) assert.match(bodies[2], /\b600\b/)
  }
  await shot('04-follow-up', 'The answers reference the selected messages')
  await page.close()
  server.close()
  await boot()
  await expect(answers()).toHaveCount(count)
  await answers().last().locator('.quoted-note').click()
  await expect(page.locator('[data-jump=true]')).toContainText(
    chain ? 'second result minus' : 'swap those two',
  )
  await shot('05-restart', 'Quote navigation after a full restart')
  assert.equal(requests.length, count)
  assert.deepEqual(verifyJournal(), bodies)
  assert.deepEqual(errors, [])
  assert.equal(readFileSync(file, 'utf8'), code)
  log(
    count +
      ' channel sends and matching ephemeral read-only jobs. No replay after restart. Source unchanged.',
  )
}
async function run() {
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  await boot()
  const editor = page.getByLabel('Team message', { exact: true })
  if (process.argv.includes('--channel')) return publicChat(editor)
  await button('Choose agents').click()
  const picker = page.getByRole('dialog', { name: 'Choose agents' })
  for (const name of ['Reviewer', 'Builder'])
    await picker.getByRole('button', { name, exact: true }).click()
  await button('Reverse reply order').click()
  await shot('01-order', 'Builder first, Reviewer second')
  await button('Apply mentions').click()
  await expect(editor).toBeFocused()
  await page.keyboard.insertText(
    'Please inspect cart.mjs. A discount cannot make the checkout total negative. Builder, what does payable(200, 500) currently return? Reviewer, independently check it and give a regression assertion. Read only this file, no edits, network or delegation.',
  )
  await expect(button('Ask both')).toBeVisible()
  await shot('02-draft', 'Draft ready with no launches')
  assert.equal(requests.length, 0)
  await editor.press('Enter')
  await expect(answers()).toHaveCount(1, { timeout: 120000 })
  await expect(
    page
      .locator('.team-message')
      .filter({ has: page.locator('.team-typing') })
      .locator('.quoted-note'),
  ).toContainText('Builder')
  await shot('03-first', 'Reviewer picked up Builder’s reply')
  await expect(answers()).toHaveCount(2, { timeout: 120000 })
  await expect(answers().last().locator('.quoted-note')).toContainText('Builder')
  await page.evaluate(() => window.__factoryFlushWrites())
  await shot('04-review', 'Reviewer answered Builder')
  assert.deepEqual(
    requests.map((r) => r.origin.reporter),
    ['Builder', 'Reviewer'],
  )
  const bodies = verifyJournal()
  assert.ok(requests[1].prompt.includes('Builder: ' + bodies[0]))
  if (signed) assert.match(bodies[0], /[-−]300/)
  log('Two ephemeral read-only turns completed. Reviewer received the exact first answer.')
  await page.close()
  server.close()
  await boot()
  await expect(answers()).toHaveCount(2)
  await answers().last().getByLabel('View exchange · 3 messages').click()
  const exchange = page.getByLabel('Team exchange', { exact: true })
  await expect(exchange.getByRole('button')).toHaveCount(3)
  await expect(exchange).toContainText('Please inspect cart.mjs')
  await shot('05-exchange', 'The original question and both answers survived restart')
  await page.keyboard.press('Escape')
  await answers().last().locator('.quoted-note').click()
  await expect(page.locator('[data-jump=true]')).toBeFocused()
  await expect(page.locator('[data-jump=true] header strong')).toHaveText('Builder')
  await shot('06-reopened', 'After server restart the quote opens the original Builder message')
  assert.equal(requests.length, 2)
  assert.deepEqual(verifyJournal(), bodies)
  assert.equal(readFileSync(file, 'utf8'), code)
  assert.deepEqual(errors, [])
  log('Both replies persisted, no resume handles, no duplicate launches, original source intact.')
}
run()
  .catch(async (e) => {
    log('Failure · ' + e.message.slice(0, 480))
    await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    process.exitCode = 1
  })
  .finally(async () => {
    await browser?.close()
    server?.close()
  })
