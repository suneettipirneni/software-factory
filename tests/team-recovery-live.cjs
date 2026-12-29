// Opt in. Two signed-in, read-only turns in a disposable checkout. No remote.
const { _electron, expect } = require('@playwright/test')
const assert = require('node:assert/strict')
const {
  existsSync,
  realpathSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
} = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-relay-')))
const base = resolve(process.env.FACTORY_EVIDENCE || root)
mkdirSync(base, { recursive: true })
const out = mkdtempSync(join(base, 'relay-'))
const repo = join(root, 'checkout')
mkdirSync(repo)
const code =
  'export async function updateResults(term, search, render) {\n  const matches = await search(term)\n  render(matches)\n}\n'
writeFileSync(join(repo, 'lookup.js'), code)
const start = Date.now()
const log = (message) => {
  const line = Math.round((Date.now() - start) / 1000) + 's · ' + message
  appendFileSync(join(out, 'JOURNAL.md'), line + '\n\n')
  console.log(line)
}
const executablePath = resolve(
  process.argv[2] || 'release/mac-arm64/Factory.app/Contents/MacOS/Factory',
)
let app, p
let reviewerPrompt = ''
const launches = [],
  errors = []
const button = (name) => p.getByRole('button', { name, exact: true })
const view = (name) => p.getByTitle(name, { exact: true }).first().click()
async function capture(name, reason) {
  await p.waitForTimeout(300)
  await p.screenshot({ path: join(out, name + '.png') })
  log('[' + reason + '](' + name + '.png)')
}
async function boot() {
  app = await _electron.launch({
    executablePath,
    args: ['--user-data-dir=' + join(root, 'profile')],
    env: {
      ...process.env,
      FACTORY_WORKSPACE: repo,
      FACTORY_PROJECTS: '',
      FACTORY_DB: join(root, 'qa.sqlite'),
    },
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.url().endsWith('/api/start')) {
      const { access, requestId, origin } = r.postDataJSON()
      if (origin.reporter === 'Reviewer') reviewerPrompt = r.postDataJSON().prompt
      launches.push({ access, requestId, origin })
      writeFileSync(join(out, 'launches.json'), JSON.stringify(launches, null, 2))
    }
  })
  await p.locator('.floor.ready').waitFor({ timeout: 32000 })
}
async function engineering() {
  await view('Team')
  await p.locator('.team-channels button').filter({ hasText: 'engineering' }).first().click()
}
async function main() {
  console.log('Evidence', out)
  writeFileSync(join(out, 'JOURNAL.md'), '# Team recovery · ' + new Date().toISOString() + '\n\n')
  await boot()
  await view('Codebase')
  await button('Search code').click()
  const dialog = p.getByRole('dialog')
  await dialog.getByLabel('Search text').fill('render(matches)')
  await dialog.getByRole('button', { name: 'Search', exact: true }).click()
  const line = dialog.getByRole('button', { name: /Open lookup.js line 3/ })
  await line.waitFor()
  await capture('01-search', 'Real source hit at lookup.js line 3')
  await line.click()
  await button('Add L3').click()
  await p.getByTitle('Open lookup.js#L3', { exact: true }).waitFor()
  await capture('02-pin', 'Line pinned for investigation')
  await p
    .getByLabel('Objective')
    .fill(
      'Review lookup.js#L3. A second search can finish before an earlier one. Builder, inspect lookup.js and use factory_team_update exactly once with kind finding to explain the precise faulty ordering. Then propose a fix for stale results in your final reply. Reviewer, check that finding, respond directly to Builder and specify one deterministic regression test. Keep each response under 80 words. Read only this file. No edits, network, delegation, or tools other than reading the file and factory_team_update.',
    )
  await button('Discuss in Team').click()
  const composer = p.getByLabel('Team message')
  await expect(composer).toHaveValue(/"lookup.js#L3"/)
  const draft = await composer.inputValue()
  await p.evaluate(() => window.__factoryFlushWrites())
  await p.reload()
  await engineering()
  await expect(composer).toHaveValue(draft)
  assert.equal(launches.length, 0)
  await capture('02-draft', 'Unsent source brief restored after reload with no model calls')
  await button('Start discussion').click()
  await p.getByLabel('Turn limit').click()
  await p.getByRole('option', { name: '2', exact: true }).click()
  // Deliver the request to Factory but simulate the window disappearing before
  // the requester receives its job ID. The response must never reach React.
  const accepted = Promise.withResolvers()
  await p.route(
    '**/api/start',
    async (route) => {
      try {
        const response = await route.fetch()
        assert.equal(response.status(), 200)
        accepted.resolve((await response.json()).id)
      } catch (error) {
        accepted.reject(error)
      }
    },
    { times: 1 },
  )
  await button('Run 2 read-only turns').click()
  const admitted = await accepted.promise
  assert.equal(launches.length, 1)
  assert.equal(launches[0].requestId, admitted)
  await capture('03-first', 'Backend admitted Builder. Withheld the reply to the launching window.')
  const recovered = p.waitForResponse(
    (r) => r.url().endsWith('/api/state') && !r.request().postDataJSON().key,
  )
  await p.reload()
  const rows = (await (await recovered).json()).tasks
  assert.equal(rows.filter((t) => t.job === admitted && t.handoff?.discussion).length, 1)
  await engineering()
  await capture('04-recovered', 'Original topic after renderer reload')
  const resume = button('Resume discussion')
  await resume.first().waitFor({ timeout: 120000 })
  assert.equal(launches.length, 1)
  const finding = p
    .locator('.team-message')
    .filter({ has: p.locator('[data-note="finding"]') })
    .filter({ has: p.locator('header strong', { hasText: /^Builder$/ }) })
  await expect(finding).toHaveCount(1)
  await p.evaluate(() => window.__factoryFlushWrites())
  const notes = await p.evaluate(async (job) => {
    const response = await fetch('/api/state', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Factory': '1',
        'X-Factory-Root': new URLSearchParams(location.hash.slice(1)).get('root'),
      },
      body: '{}',
    })
    const task = (await response.json()).tasks.find((t) => t.job === job)
    return task.entries.flatMap((e) => (e.teamUpdate ? [e.teamUpdate] : []))
  }, admitted)
  assert.equal(notes.length, 1)
  const { author, kind, body } = notes[0]
  assert.equal(author, 'Builder')
  assert.equal(kind, 'finding')
  assert.equal(notes[0].job, admitted)
  await capture('04-finding', 'Builder finding in the Team discussion before Reviewer launch')
  await capture('05-paused', 'Reply recovered. No second launch until explicit resume.')
  await resume.first().click()
  await p
    .getByText(/Discussion finished after 2 turns/)
    .first()
    .waitFor({ timeout: 120000 })
  await p.evaluate(() => window.__factoryFlushWrites())
  assert.equal(launches.length, 2)
  assert.deepEqual(
    launches.map((x) => x.access),
    ['read-only', 'read-only'],
  )
  assert.deepEqual(
    launches.map((x) => x.origin.reporter),
    ['Builder', 'Reviewer'],
  )
  assert.notEqual(launches[0].requestId, launches[1].requestId)
  const relay = JSON.stringify({ author, kind, body })
  assert.equal(
    reviewerPrompt.split(relay).length,
    2,
    'Expected the exact Builder finding once in the Reviewer request',
  )
  writeFileSync(join(out, 'relay.txt'), relay + '\n')
  log('Confirmed [the attributed finding](relay.txt) once in the Reviewer prompt.')
  await capture('06-finished', 'Reviewer responded to Builder')
  const messages = p.locator('.team-message')
  writeFileSync(join(out, 'thread.txt'), (await messages.allInnerTexts()).join('\n\n'))
  await messages
    .filter({ has: p.locator('header strong', { hasText: /^Reviewer$/ }) })
    .getByText(/Open SF-/)
    .last()
    .click()
  await expect(p.locator('.handoff')).toContainText('Handed off by Builder')
  await capture('07-handoff', 'Transcript names the referring agent')
  await p.locator('.handoff button').click()
  await expect(p.locator('.handoff')).toContainText('Handed off by You')
  await expect(p.locator('.inspector .log [data-kind="finding"]')).toContainText(body)
  await capture('07-finding', 'Matching Team note in the original Builder transcript')
  await app.close()
  await verifyRestart()
}
async function verifyRestart() {
  await boot()
  await engineering()
  await p
    .getByText(/Review lookup.js#L3/)
    .first()
    .waitFor()
  await expect(p.getByTitle('Open lookup.js#L3 in Codebase')).toBeVisible()
  await expect(p.getByLabel('Team message')).toHaveValue('')
  await expect(
    p
      .locator('.team-message')
      .filter({ has: p.locator('[data-note="finding"]') })
      .filter({ has: p.locator('header strong', { hasText: /^Builder$/ }) }),
  ).toHaveCount(1)
  assert.equal(await button('Resume discussion').count(), 0)
  assert.equal(await button('Retry discussion').count(), 0)
  assert.equal(launches.length, 2)
  assert.deepEqual(errors, [])
  assert.equal(readFileSync(join(repo, 'lookup.js'), 'utf8'), code)
  await capture('08-restart', 'Restart retained the topic with no new run')
  log(
    'Verified [two read-only admissions](launches.json) and [the exchange](thread.txt). Source remained unchanged.',
  )
  log('Workflow complete.')
}
main()
  .catch(async (error) => {
    process.exitCode = 1
    writeFileSync(join(out, 'failure.txt'), error.stack)
    log('FAILED · [Details](failure.txt)')
    console.error(error.message.slice(0, 420))
    if (p && !p.isClosed()) await capture('failure', 'Failure evidence').catch(() => {})
  })
  .finally(async () => {
    if (existsSync(join(out, 'JOURNAL.md'))) require('./workflow-report.cjs')(out)
    await app?.close()
  })
