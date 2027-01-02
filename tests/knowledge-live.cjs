const { openView } = require('./fixtures/openView.ts')
// Uses a fixture unless --signed-in is passed. One read-only Codex turn.
const { chromium, expect } = require('@playwright/test')
const { DatabaseSync } = require('node:sqlite')
const { randomUUID } = require('node:crypto')
const {
  mkdirSync,
  existsSync,
  mkdtempSync,
  realpathSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
  rmSync,
} = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const assert = require('node:assert/strict')
const { startFactory } = require('../server/service.ts')
const signed = process.argv.includes('--signed-in')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'sf-notes-')))
const workspace = join(root, 'checkout')
const db = join(root, 'local.sqlite')
const base = resolve(process.env.FACTORY_EVIDENCE || tmpdir())
mkdirSync(base, { recursive: true })
const out = mkdtempSync(join(base, signed ? 'live-' : 'fixture-'))
console.log('Evidence', out)
const start = Date.now()
const log = (message) => {
  const line = Math.round((Date.now() - start) / 100) / 10 + 's · ' + message
  appendFileSync(join(out, 'JOURNAL.md'), line + '\n\n')
  console.log(line)
}
const marker = 'CART-' + randomUUID().slice(0, 8)
const policy = 'Discounts must never yield a negative total. Policy ID ' + marker + '.'
const name = 'Checkout safeguards'
const source = 'export const total = (price, discount) => price - discount\n'
const secret = 'unselected-' + randomUUID()
let server, browser, page
const label = (name) => page.getByLabel(name, { exact: true })
const button = (name) => page.getByRole('button', { name, exact: true })
const nav = (name) => openView(page, name)
const capture = async (name, summary) => {
  await page.screenshot({ path: join(out, name + '.png') })
  log('[' + summary + '](' + name + '.png)')
}
function data() {
  const conn = new DatabaseSync(db, { readOnly: true })
  try {
    return {
      jobs: conn.prepare('select access, outcome from jobs').all(),
      tasks: JSON.parse(
        conn.prepare("select body from state where name='tasks'").get()?.body || '[]',
      ),
      events: conn
        .prepare('select body from events order by seq')
        .all()
        .map((e) => JSON.parse(e.body)),
    }
  } finally {
    conn.close()
  }
}
async function main() {
  writeFileSync(
    join(out, 'JOURNAL.md'),
    '# Knowledge workflow · ' +
      (signed ? 'Signed-in Codex' : 'Fixture') +
      ' · ' +
      new Date().toISOString() +
      '\n\n',
  )
  mkdirSync(workspace)
  writeFileSync(join(workspace, 'ledger.mjs'), source)
  process.env.FACTORY_DB = db
  process.env.FACTORY_PROJECTS = ''
  server = await startFactory(
    workspace,
    0,
    resolve('dist'),
    signed ? 'codex' : resolve('tests/fixtures/codex'),
  )
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  page = await browser.newPage({ viewport: { width: 1300, height: 880 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(15000)
  const errors = []
  const sent = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (request.url().endsWith('/api/start')) sent.push(request.postDataJSON().prompt)
  })
  await page.goto(server.url)
  await openView(page, 'Factory floor')
  await page.locator('.floor.ready').waitFor({ timeout: 30000 })
  await nav('Team')
  await label('Team message').fill(policy)
  await button('Post').click()
  await expect(label('Team message')).toHaveText('')
  await label('Team message').fill(secret)
  await page
    .locator('.team-message')
    .filter({ hasText: marker })
    .getByRole('button', { name: 'Save to Knowledge' })
    .click()
  await label('Reference title').fill(name)
  await capture('01-note', 'Save one local message as a project reference')
  await button('Save reference').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(label('Team message')).toHaveText(secret)
  await label('Team message').clear()
  await label('New session').first().click()
  await label('Session title').fill('Review checkout discounts')
  await label('Instructions').fill(
    'Read only. Inspect ledger.mjs with cat ledger.mjs. Calculate total(80,120), compare the result with the attached policy and quote its exact policy ID. Do not edit files, use the network or delegate. Reply briefly.',
  )
  const check = page.getByRole('checkbox', { name, exact: true })
  await expect(check).not.toBeChecked()
  await expect(page.locator('.reference-row').filter({ hasText: name })).toContainText('Suggested')
  await check.click()
  await button('Preview ' + name).click()
  await capture('02-selected', 'Inspect the suggested note and choose it explicitly')
  await button('Add to queue').click()
  await expect(button('Review and launch')).toBeVisible()
  await expect.poll(() => data().tasks[0]?.referenceReceipts?.length).toBe(1)
  await nav('Knowledge')
  await page.getByTitle('Manage ' + name).click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  const note = label('Reference text')
  const updated = (await note.inputValue()) + '\nRefunds require manual review.'
  await note.fill(updated)
  await button('Save reference').click()
  await page.getByRole('button', { name: 'Version history for ' + name }).waitFor()
  await page.reload()
  await nav('Reports')
  await page.getByRole('tab', { name: 'Queue', exact: true }).click()
  await expect(label('Select Review checkout discounts')).toBeDisabled()
  await page.locator('.queue-item').getByText('Review checkout discounts').click()
  await button('Review and launch').click()
  await expect(button('Run with Codex')).toBeDisabled()
  await button('Compare references').click()
  await page.locator('diffs-container').first().waitFor()
  await capture('03-diff', 'Updated note requires explicit confirmation')
  await page.keyboard.press('Escape')
  await page.getByRole('checkbox', { name: 'Use current versions' }).click()
  await expect(label('Access')).toContainText('Read only')
  assert.equal(data().jobs.length, 0)
  await button('Run with Codex').click()
  await expect(page.locator('.inspector .status')).toContainText('In review', { timeout: 120000 })
  await expect.poll(() => data().tasks[0]?.outcome).toBe('completed')
  assert.equal(sent.length, 1)
  const { tasks, jobs, events } = data()
  assert.deepEqual(
    jobs,
    [{ access: 'read-only', outcome: 'completed' }].map((row) =>
      Object.assign(Object.create(null), row),
    ),
  )
  const [receipt] = tasks[0].referenceReceipts
  assert.equal(receipt.version, 2)
  assert.equal(sent[0].slice(receipt.start, receipt.end), updated)
  assert.ok(!sent[0].includes(secret))
  const text = tasks[0].entries
    .filter((e) => e.kind === 'assistant')
    .map((e) => e.text)
    .join('\n')
  writeFileSync(join(out, 'response.txt'), text)
  if (signed) {
    assert.ok(text.includes(marker))
    assert.match(text, /[-−]40/)
    assert.ok(
      events.some(
        (e) =>
          e.item?.type === 'command_execution' &&
          e.item.command.includes('ledger.mjs') &&
          e.item.exit_code === 0,
      ),
    )
  }
  assert.equal(readFileSync(join(workspace, 'ledger.mjs'), 'utf8'), source)
  log(
    'One read-only job, exact v2 text, unsent draft excluded. ' +
      events.filter((e) => e.type === 'agent_message.delta').length +
      ' text deltas. [Operator result](response.txt)',
  )
  await capture('04-result', 'Read-only verdict in the transcript')
  await page.reload()
  await nav('Sessions')
  await page.locator('.row').filter({ hasText: 'Review checkout discounts' }).click()
  await button('Session references').click()
  await expect(page.getByRole('dialog')).toContainText(marker)
  await expect(page.getByRole('dialog')).toContainText('Refunds require manual review.')
  await capture(
    '05-reference',
    'After reload the original attached text and revision are available',
  )
  assert.equal(data().jobs.length, 1)
  assert.deepEqual(errors, [])
  log('Workflow complete.')
}
main()
  .catch(async (error) => {
    log('Failed · ' + error.message.slice(0, 330))
    console.error(error.stack.slice(0, 660))
    await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    process.exitCode = 1
  })
  .finally(async () => {
    await browser?.close()
    server?.close()
    rmSync(root, { recursive: true, force: true })
    if (existsSync(join(out, 'JOURNAL.md'))) require('./workflow-report.cjs')(out)
  })
