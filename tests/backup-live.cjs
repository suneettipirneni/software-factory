const { openView } = require('./fixtures/openView.ts')
// Uses the fixture unless --signed-in explicitly enables one real read-only turn.
const { chromium, expect } = require('@playwright/test')
const {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  rmSync,
} = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const assert = require('node:assert/strict')
const { startFactory } = require('../server/service.ts')
const signed = process.argv.includes('--signed-in')
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'sf-restore-')))
const repo = join(temp, 'inventory')
mkdirSync(repo)
const sample = 'export function stock(sold, remaining) { return remaining - sold }\n'
writeFileSync(join(repo, 'stock.mjs'), sample)
const live = join(temp, 'workspace.sqlite')
const base = resolve(process.env.FACTORY_EVIDENCE || tmpdir())
mkdirSync(base, { recursive: true })
const out = mkdtempSync(join(base, signed ? 'signed-' : 'fixture-'))
console.log('Evidence', out)
const started = Date.now()
const log = (message) => {
  const line = Math.round((Date.now() - started) / 1000) + 's · ' + message
  appendFileSync(join(out, 'JOURNAL.md'), line + '\n\n')
  console.log(line)
}
const label = (name) => page.getByLabel(name, { exact: true })
const button = (name) => page.getByRole('button', { name, exact: true })
const capture = async (name, description) => {
  await page.screenshot({ path: join(out, name + '.png') })
  log('[' + description + '](' + name + '.png)')
}
function journal(path) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const jobs = db.prepare('SELECT id,access,outcome FROM jobs').all()
    const events = db.prepare('SELECT seq, body FROM events ORDER BY seq').all()
    return { jobs, events }
  } finally {
    db.close()
  }
}
let browser,
  service,
  page,
  launches = 0
const errors = []
async function start(file, port) {
  process.env.FACTORY_DB = file
  process.env.FACTORY_PROJECTS = ''
  service = await startFactory(
    repo,
    port,
    resolve('dist'),
    signed ? 'codex' : resolve('tests/fixtures/codex'),
  )
}
async function main() {
  writeFileSync(
    join(out, 'JOURNAL.md'),
    '# Workspace recovery · ' +
      (signed ? 'Signed-in Codex' : 'Fixture') +
      ' · ' +
      new Date().toISOString() +
      '\n\n',
  )
  await start(live, 0)
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  page = await browser.newPage({ viewport: { width: 1260, height: 880 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(16000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) launches++
  })
  await page.goto(service.url)
  await openView(page, 'Factory floor')
  await page.locator('.floor.ready').waitFor({ timeout: 32000 })
  const title = 'Inventory shortfall review'
  await label('New session').first().click()
  await label('Session title').fill(title)
  await label('Instructions').fill(
    signed
      ? 'Read only. Send a short progress message. Run exactly one shell command: sleep 10 && cat stock.mjs . Then compute stock(11, 7), explain the edge case, and suggest one regression test. No edits, delegation, network or other commands.'
      : 'Test live steer',
  )
  await expect(label('Access')).toContainText('Read only')
  await button('Run with Codex').click()
  await button('Steer').waitFor({ timeout: 45000 })
  if (signed) await page.locator('.log .tool').first().waitFor({ timeout: 45000 })
  else await expect(page.locator('.log')).toContainText('Checking the existing implementation.')
  await capture('01-running', 'Read-only session running')
  const pinned = page.url()
  await page.getByTitle('Workspace details', { exact: true }).first().click()
  const storagePanel = page.getByRole('region', { name: 'Workspace storage' })
  await storagePanel.getByText('Journal', { exact: true }).waitFor()
  assert.match(await storagePanel.innerText(), /free of/)
  await capture('01-storage', 'Local space during the active turn')
  await button('Create backup').click()
  await expect(page.getByText(/Backup verified/)).toBeVisible()
  await expect(page.getByText(/turn was running/)).toBeVisible()
  const path = await page.locator('.backup-path code').textContent()
  const snapshot = journal(path)
  assert.equal(snapshot.jobs[0].outcome, 'running')
  assert.ok(snapshot.events.length > 0)
  await capture('02-snapshot', 'Verified snapshot while the turn was running')
  await button('Create recovery copy').click()
  await expect(page.getByText(/Recovery copy verified/)).toBeVisible()
  const recovery = await page.locator('.backup-path code').textContent()
  assert.notEqual(recovery, path)
  assert.deepEqual(journal(recovery), snapshot)
  await capture('03-copy', 'Isolated recovery database ready')
  await page.setViewportSize({ width: 320, height: 810 })
  const region = page.getByRole('region', { name: 'Local backups' })
  await region.locator('.backup-receipt').scrollIntoViewIfNeeded()
  await capture('04-mobile', 'Recovery at 320 pixels')
  for (const target of [region, page.getByRole('dialog')])
    assert.ok(
      await target.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'Overflow at 320px',
    )
  await page.setViewportSize({ width: 1260, height: 880 })
  await page.keyboard.press('Escape')
  if (!signed) {
    await label('Message').fill('Complete now')
    await button('Steer').click()
  }
  await expect(label('Send to Codex')).toBeVisible({ timeout: 95000 })
  await expect(page.locator('.log')).toContainText(signed ? /[-−]4/ : /Finished after steering/)
  const complete = journal(live)
  assert.equal(complete.jobs.length, 1)
  assert.equal(complete.jobs[0].outcome, 'completed')
  assert.equal(complete.jobs[0].access, 'read-only')
  assert.deepEqual(complete.events.slice(0, snapshot.events.length), snapshot.events)
  await capture('05-done', 'Original turn completed with its full transcript')
  log(
    'Snapshot contained ' +
      snapshot.events.length +
      ' events. Original finished with ' +
      complete.events.length +
      ' events and the same prefix.',
  )
  const port = Number(new URL(service.url).port)
  service.close()
  await start(recovery, port)
  assert.equal(page.url(), pinned)
  await page.reload()
  await expect(page.getByText(/Workspace changed/).first()).toBeVisible()
  await capture('06-stale', 'Old tab cannot access the recovered journal on the same port')
  await button('Open current workspace').click()
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByText(title, { exact: true }).first().click()
  await expect(page.locator('.inspector')).toContainText(/interrupted|restarted/i)
  await capture('07-interrupted', 'New window shows the unfinished turn without auto-running it')
  await button('Open as new draft').click()
  await expect(label('Session title')).toHaveValue(title)
  await expect(label('Access')).toContainText('Read only')
  await capture('08-draft', 'Recovered session opens as a fresh read-only draft')
  const restored = journal(recovery)
  assert.deepEqual(restored.events, snapshot.events)
  assert.equal(restored.jobs.length, 1)
  assert.equal(restored.jobs[0].outcome, 'interrupted')
  assert.deepEqual(journal(live), complete)
  assert.deepEqual(journal(path), snapshot)
  assert.equal(launches, 1)
  assert.deepEqual(errors, [])
  assert.equal(readFileSync(join(repo, 'stock.mjs'), 'utf8'), sample)
  log(
    'Exactly one launch. Original, backup and recovery outcomes were completed, running and interrupted. Source unchanged.',
  )
  log('Workflow complete.')
}
main()
  .catch(async (e) => {
    log('Failed · ' + e.message.slice(0, 380))
    console.error(e.stack?.slice(0, 800))
    await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    process.exitCode = 1
  })
  .finally(async () => {
    await browser?.close()
    service?.close()
    require('./workflow-report.cjs')(out)
    rmSync(temp, { recursive: true, force: true })
  })
