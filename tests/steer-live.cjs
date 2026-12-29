// Opt in. One signed-in Codex turn in a disposable read-only checkout.
const { _electron, expect } = require('@playwright/test')
const { DatabaseSync } = require('node:sqlite')
const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
const {
  realpathSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
} = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'sf-steer-')))
const base = resolve(process.env.FACTORY_EVIDENCE || root)
mkdirSync(base, { recursive: true })
const out = mkdtempSync(join(base, 'live-'))
const repo = join(root, 'checkout')
mkdirSync(repo)
const source = 'export const netCents = (price, discount) => price - discount\n'
writeFileSync(join(repo, 'ledger.mjs'), source)
const dbPath = join(root, 'qa.sqlite')
const waiting = process.argv.includes('--waiting')
const blocker = waiting || process.argv.includes('--browser-blocker')
const fromTeam = blocker || process.env.FACTORY_STEER_FROM_TEAM === '1'
const start = Date.now()
const log = (message) => {
  const line = Math.round((Date.now() - start) / 100) / 10 + 's · ' + message
  appendFileSync(join(out, 'JOURNAL.md'), line + '\n\n')
  console.log(line)
}
const label = (name) => p.getByLabel(name, { exact: true })
const button = (name) => p.getByRole('button', { name, exact: true })
let app, p
async function capture(name, reason) {
  await p.screenshot({ path: join(out, name + '.png') })
  log('[' + reason + '](' + name + '.png)')
}
async function main() {
  console.log('Evidence', out)
  writeFileSync(join(out, 'JOURNAL.md'), '# Live steering · ' + new Date().toISOString() + '\n\n')
  if (blocker) {
    process.env.FACTORY_DB = dbPath
    process.env.FACTORY_PROJECTS = ''
    const server = await require('../server/service.ts').startFactory(
      repo,
      0,
      resolve('dist'),
      'codex',
    )
    app = { close: () => server.close() }
    const browser = await require('@playwright/test').chromium.launch({
      args: ['--enable-unsafe-swiftshader'],
    })
    app = {
      close: async () => {
        await browser.close()
        server.close()
      },
    }
    p = await browser.newPage({ viewport: { width: 1280, height: 840 }, reducedMotion: 'reduce' })
    await p.goto(server.url)
  } else {
    app = await _electron.launch({
      executablePath: resolve(
        process.argv[2] || 'release/mac-arm64/Factory.app/Contents/MacOS/Factory',
      ),
      args: ['--user-data-dir=' + join(root, 'profile')],
      env: { ...process.env, FACTORY_WORKSPACE: repo, FACTORY_PROJECTS: '', FACTORY_DB: dbPath },
    })
    p = await app.firstWindow()
  }
  p.setDefaultTimeout(20000)
  const errors = []
  let launches = 0
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.url().endsWith('/api/start')) launches++
  })
  await p.locator('.floor.ready').waitFor({ timeout: 35000 })
  await label('New session').first().click()
  await label('Session title').fill('Review checkout discounts')
  await label('Instructions').fill(
    blocker
      ? 'Read only. Business rules for excess discounts are missing. Start by calling factory_team_update once with kind blocker to ask whether to clamp the total at zero. While I answer, run exactly one command: sleep 10 && cat ledger.mjs . Then briefly explain the current behavior and use my answer to state the desired behavior. Do not edit, delegate, use the network or run other commands.'
      : 'Read only. Send a short progress message. Run exactly one shell command: sleep 7 && cat ledger.mjs . Then briefly explain what happens when the discount exceeds the price. Do not edit, delegate, use the network or run other commands.',
  )
  await expect(label('Access')).toContainText('Read only')
  await button('Run with Codex').click()
  const marker = 'CHECK-' + randomUUID().slice(0, 6)
  await button('Steer').waitFor({ timeout: 40000 })
  const instruction =
    (blocker
      ? 'Yes, clamp the final total to zero. Give the current result before the desired one. '
      : '') +
    'Also calculate netCents(80, 120). Include the number and end with ' +
    marker +
    '.'
  if (!fromTeam) await label('Message').fill(instruction)
  await p.locator('.log .tool').first().waitFor({ timeout: 40000 })
  await capture('01-in-flight', 'Read-only checkout review in progress')
  if (fromTeam) {
    await p.getByTitle('Session actions').click()
    await p.getByText('Open team thread', { exact: true }).click()
    if (blocker) {
      await p.getByTitle('Back to channel').click()
      const question = p
        .getByRole('region', { name: 'Active project sessions' })
        .getByRole('button', { name: /Needs input/ })
      await expect(question).toHaveCount(1)
      await capture('01-question', 'Live question in the project session strip')
      if (waiting) {
        const queue = p.getByRole('region', { name: 'Waiting on you' })
        await queue.getByRole('button', { name: /^Question/ }).click()
        await capture('01-request', 'Waiting on you focused the exact live question')
      } else await question.click()
      await expect(p.locator('.team-message[data-jump] [data-note="blocker"]')).toBeVisible()
      const answer = p.getByRole('button', { name: /^Answer SF-/ })
      await answer.click()
      await expect(answer).toHaveAttribute('aria-pressed', 'true')
      await expect(label('Team message')).toBeFocused()
    }
    await label('Team message').fill(instruction)
    await expect(button(blocker ? 'Answer blocker' : 'Steer session')).toBeEnabled()
    await capture('01-team', 'Thread for the running job with a pending instruction')
  }
  const result = p.waitForResponse((r) => r.url().endsWith('/api/steer'))
  await button(blocker ? 'Answer blocker' : fromTeam ? 'Steer session' : 'Steer').click()
  const response = await result
  assert.equal(response.status(), 200, await response.text())
  if (fromTeam) {
    const receipt = p.locator('.team-message').filter({ hasText: marker })
    await expect(receipt).toHaveCount(1)
    await expect(receipt.locator('[data-note="steering"]')).toBeVisible()
    await expect(label('Team message')).toHaveText('')
    if (blocker) {
      await expect(receipt.locator('.quoted-note')).toBeVisible()
      await expect(p.locator('.team-blocker')).toHaveCount(0)
      if (waiting) await expect(p.getByRole('region', { name: 'Waiting on you' })).toHaveCount(0)
    }
    await capture('02-team', 'One confirmed Team receipt, with the draft cleared')
    await receipt.getByRole('button', { name: /Transcript SF-/ }).click()
  }
  await expect(
    p.locator('.log').getByText(blocker ? 'Blocker answered by you' : 'Steered by you'),
  ).toHaveCount(1)
  await capture('02-accepted', 'Instruction accepted during the same command')
  await expect(label('Send to Codex')).toBeVisible({ timeout: 100000 })
  await expect(p.locator('.log .turn-assistant').last()).toContainText(marker)
  await expect(p.locator('.log .turn-assistant').last()).toContainText(/[-−]40/)
  await p.waitForTimeout(500)
  await capture('03-completed', 'Codex used the new input and computed the boundary case')
  assert.equal(launches, 1)
  assert.equal(readFileSync(join(repo, 'ledger.mjs'), 'utf8'), source)
  assert.deepEqual(errors, [])
  const db = new DatabaseSync(dbPath, { readOnly: true })
  const jobs = db.prepare('SELECT access,outcome FROM jobs').all()
  const events = db
    .prepare('SELECT body FROM events ORDER BY seq')
    .all()
    .map((row) => JSON.parse(row.body))
  db.close()
  const timeline = events.map(({ type, timestamp, seq }) => ({ type, timestamp, seq }))
  writeFileSync(join(out, 'timeline.json'), JSON.stringify(timeline, null, 2))
  assert.equal(jobs.length, 1)
  assert.equal(jobs[0].access, 'read-only')
  assert.equal(jobs[0].outcome, 'completed')
  for (const type of ['turn.started', 'turn.steered', 'turn.completed'])
    assert.equal(events.filter((e) => e.type === type).length, 1)
  assert.equal(events.find((e) => e.type === 'turn.steered').text, instruction)
  const command = events.find(
    (e) => e.type === 'item.started' && e.item.type === 'command_execution',
  )
  const finish =
    command && events.find((e) => e.type === 'item.completed' && e.item.id === command.item.id)
  const receipt = events.find((e) => e.type === 'turn.steered')
  if (blocker) {
    const question = events.find((e) => e.type === 'team.update' && e.update.kind === 'blocker')
    assert.ok(question && question.seq < receipt.seq && question.update.id === receipt.blockerId)
    log('The answer references the exact blocker issued by the running agent.')
  }
  assert.ok(
    command && finish && command.seq < receipt.seq && receipt.seq < finish.seq,
    'Receipt was outside the running command',
  )
  log(
    'One completed read-only job. One steering receipt. ' +
      events.filter((e) => e.type === 'agent_message.delta').length +
      ' streamed text updates. Unchanged source. [Event timeline](timeline.json)',
  )
  log('Workflow complete.')
}
main()
  .catch(async (e) => {
    log('Failed · ' + e.message.slice(0, 300))
    await p?.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    process.exitCode = 1
  })
  .finally(async () => {
    await app?.close()
    require('./workflow-report.cjs')(out)
  })
