const { openView } = require('./fixtures/openView.ts')
// Runs with the local fixture by default. --signed-in authorizes one four-turn
// cycle. Only the Builder can edit the temporary Git checkout.
const { chromium, expect } = require('@playwright/test')
const { DatabaseSync } = require('node:sqlite')
const { execFileSync, spawnSync } = require('node:child_process')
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
const fromTeam = process.argv.includes('--from-team')
const resumeDraft = process.argv.includes('--resume-draft')
const promote = process.argv.includes('--promote-check')
const required = promote || process.argv.includes('--require-check')
if (required && (!signed || !fromTeam))
  throw Error('--require-check needs --signed-in and --from-team')
const threadGuidance = required
  ? 'Independently assert netCents(200, 199) returns exactly 1 cent without editing tests.'
  : 'Mention the excess discount result in your handoff to the Tester.'
const guideReceipt = () =>
  page
    .locator('.team-message')
    .filter({ hasText: required ? /Required check after SF-/ : /Guidance after SF-/ })
const observation = 'A 500 cent discount on a 200 cent basket shows a negative total.'
const testCriterion = 'All three node tests pass.'
const excluded = 'Unrelated marketing discussion to leave out of the delivery.'
const receipt = () =>
  page.getByRole('article', { name: 'Delivery · Prevent negative order totals' })
const root = realpathSync(mkdtempSync(join(tmpdir(), 'sf-gate-')))
const cwd = join(root, 'store')
const db = join(root, 'journal.sqlite')
const base = resolve(process.env.FACTORY_EVIDENCE || tmpdir())
mkdirSync(base, { recursive: true })
const out = mkdtempSync(join(base, signed ? 'live-' : 'fixture-'))
console.log('Evidence', out)
const start = Date.now()
function log(text) {
  const line = ((Date.now() - start) / 1000).toFixed(1) + 's · ' + text
  appendFileSync(join(out, 'JOURNAL.md'), line + '\n\n')
  console.log(line)
}
// Summarize routing without storing raw prompts in the evidence bundle.
function auditConversation(steps) {
  const authors = new Map()
  for (const step of steps) {
    const shown = step.prompt
      .split('\n')
      .filter((line) => line.startsWith('{"from":') && line.includes('"replyId":'))
      .map((line) => JSON.parse(line))
    const visible = new Set(shown.map((row) => row.replyId))
    for (const row of shown) {
      assert.equal(authors.get(row.replyId), row.from)
      if (row.replyTo) assert.ok(visible.has(row.replyTo))
    }
    const updates = step.teamUpdates ?? []
    const replies = []
    for (const note of updates) {
      if (note.replyTo) {
        assert.ok(visible.has(note.replyTo))
        replies.push(authors.get(note.replyTo))
      }
      authors.set(note.id, note.author)
    }
    const links = shown.filter((row) => row.replyTo).length
    log(
      step.role +
        ' · Notes received ' +
        shown.length +
        ' · Reply links ' +
        links +
        ' · Notes sent ' +
        updates.length +
        '.' +
        (replies.length ? ' Replied to ' + replies.join(', ') + '.' : ''),
    )
  }
}
const execute = (name, ...args) =>
  execFileSync(name, args, {
    cwd,
    encoding: 'utf8',
    timeout: 10000,
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  })
const git = (...args) => execute('git', '-c', 'core.hooksPath=/dev/null', ...args)
const brief =
  'Fix netCents in price.mjs so a discount cannot create a negative total. This is a local fixture. Lead must inspect, then hand off a brief plan only. Builder edit only price.mjs and run node --test price.test.mjs. Tester and Reviewer independently run node --test price.test.mjs and inspect git diff. Do not commit, delegate or use the network.'
const guidance =
  'Preserve the existing two-argument API. Include the exact equal-price boundary in the handoff.'
const source = 'export const netCents = (price, discount) => price - discount\n'
let server, browser, page
const button = (name) => page.getByRole('button', { name, exact: true })
const label = (name) => page.getByLabel(name, { exact: true })
const nav = (name) => page.getByTitle(name, { exact: true }).click()
const panel = () => page.locator('.builder-handoff')
async function shot(name, title) {
  await page.screenshot({ path: join(out, name + '.png') })
  log('[' + title + '](' + name + '.png)')
}
function inspect() {
  const conn = new DatabaseSync(db, { readOnly: true })
  try {
    return {
      goal: JSON.parse(conn.prepare('SELECT body FROM goals').get().body),
      jobs: conn.prepare('SELECT id,access,outcome FROM jobs ORDER BY rowid').all(),
    }
  } finally {
    conn.close()
  }
}
function inspectDraft() {
  const conn = new DatabaseSync(db, { readOnly: true })
  try {
    const drafts = conn.prepare('SELECT id,input FROM goal_drafts WHERE input IS NOT NULL').all()
    const jobs = conn.prepare('SELECT count(*) AS count FROM jobs').get().count
    const goals = conn.prepare('SELECT count(*) AS count FROM goals').get().count
    return { drafts, jobs, goals }
  } finally {
    conn.close()
  }
}
async function verifyNarrowHandoff() {
  await page.setViewportSize({ width: 320, height: 780 })
  await button('Approve & run').scrollIntoViewIfNeeded()
  await button('Approve & run').click({ trial: true })
  await expect
    .poll(() =>
      button('Approve & run').evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return [0.2, 0.5, 0.8].every((p) =>
          el.contains(document.elementFromPoint(x + width / 2, y + p * height)),
        )
      }),
    )
    .toBe(true)
  await shot('03-narrow', 'Builder request at 320px')
  assert.ok(
    await panel().evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth + 1 &&
        el.getBoundingClientRect().right <= window.innerWidth + 1,
    ),
  )
  await page.setViewportSize({ width: 1360, height: 920 })
}
async function main() {
  writeFileSync(
    join(out, 'JOURNAL.md'),
    '# Builder handoffs · ' +
      (signed ? 'Signed-in Codex' : 'Local fixture') +
      ' · ' +
      new Date().toISOString() +
      '\n\n',
  )
  mkdirSync(cwd)
  writeFileSync(join(cwd, 'price.mjs'), source)
  writeFileSync(
    join(cwd, 'price.test.mjs'),
    [
      "import assert from 'node:assert/strict'",
      "import test from 'node:test'",
      "import {netCents} from './price.mjs'",
      "test('normal',()=>assert.equal(netCents(500,200),300))",
      "test('equal',()=>assert.equal(netCents(500,500),0))",
      "test('excess',()=>assert.equal(netCents(200,500),0))",
    ].join('\n') + '\n',
  )
  git('init', '-q', '-b', 'main')
  git('add', '.')
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'Baseline',
  )
  const baseline = git('rev-parse', 'HEAD').trim()
  if (signed) {
    const before = spawnSync(process.execPath, ['--test', 'price.test.mjs'], {
      cwd,
      env: { PATH: process.env.PATH },
      encoding: 'utf8',
      timeout: 10000,
    })
    assert.equal(before.status, 1)
    assert.match(before.stdout, /fail 1\b/)
    assert.match(before.stdout, /excess/)
    writeFileSync(join(out, 'baseline.txt'), before.stdout)
    log('[Baseline](baseline.txt) reproduced a negative total for an excess discount.')
  }
  process.env.FACTORY_DB = db
  process.env.FACTORY_PROJECTS = ''
  server = await startFactory(
    cwd,
    0,
    resolve('dist'),
    signed ? 'codex' : resolve('tests/fixtures/codex'),
  )
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  page = await browser.newPage({ viewport: { width: 1360, height: 920 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(server.url)
  await openView(page, 'Factory floor')
  await page.locator('.floor.ready').waitFor({ timeout: 30000 })
  if (fromTeam) {
    await nav('Team')
    await label('Team message').fill(observation)
    await button('Post').click()
    await button('Reply').click()
    await label('Team message').fill(excluded + ' ' + testCriterion)
    await button('Post').click()
    await expect(page.locator('.team-message')).toHaveCount(2)
    await button('Plan goal').first().click()
    await expect(page.getByRole('checkbox', { name: /Unrelated marketing/ })).not.toBeChecked()
    await button('Choose excerpt').last().click()
    const field = label('Choose excerpt from You')
    await field.selectText()
    await field.press('ArrowRight')
    for (const _ of testCriterion) await field.press('Shift+ArrowLeft')
    await button('Use selection').click()
    await shot(
      '00-source',
      'Include the checkout observation and only the test criterion from the reply',
    )
  } else {
    await nav('Goals')
    await button('New goal').click()
  }
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await label('Goal title').fill('Prevent negative order totals')
  await label('Desired result').fill(brief)
  const behavior = 'Normal discounts are preserved and equal or excess discounts yield zero.'
  await label('Success criteria').fill(fromTeam ? behavior : behavior + '\n' + testCriterion)
  if (fromTeam) {
    await button('Add criterion').last().click()
    await expect(label('Success criteria')).toHaveValue(behavior + '\n' + testCriterion)
  }
  if (signed) {
    await label('Maximum cycles').click()
    await page.getByRole('option', { name: '1', exact: true }).click()
  }
  const review = page.getByRole('switch', { name: 'Review Builder handoffs' })
  await expect(review).not.toBeChecked()
  await page.getByRole('switch', { name: /Allow Builder to edit/ }).click()
  await expect(review).toBeChecked()
  await shot('01-permissions', 'Workspace writes default to individual review')
  let draftId
  if (resumeDraft) {
    await button('Save draft').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const saved = inspectDraft()
    assert.equal(saved.jobs, 0)
    assert.equal(saved.goals, 0)
    assert.equal(saved.drafts.length, 1)
    draftId = saved.drafts[0].id
    const input = JSON.parse(saved.drafts[0].input)
    assert.equal(input.instructions, brief)
    assert.equal(input.write, true)
    assert.equal(input.reviewBuilders, true)
    if (fromTeam)
      assert.deepEqual(
        input.source.messages.map((m) => m.body),
        [observation, testCriterion],
      )
    await page.goto('about:blank')
    server.close()
    server = await startFactory(
      cwd,
      0,
      resolve('dist'),
      signed ? 'codex' : resolve('tests/fixtures/codex'),
    )
    await page.goto(server.url)
    await nav('Goals')
    await button('Goal drafts').click()
    await expect(button('Edit Prevent negative order totals')).toBeVisible()
    await shot('01-drafts', 'Recover the saved brief after restarting the backend and renderer')
    await button('Edit Prevent negative order totals').click()
    await page.getByRole('button', { name: 'Delivery options' }).click()
    await expect(review).toBeChecked()
    await expect(label('Desired result')).toHaveValue(brief)
    await expect(label('Maximum cycles')).toHaveText(signed ? '1' : 'No maximum')
    assert.deepEqual(inspectDraft(), saved)
    await shot('01-reopen', 'Review restored permissions and checks with zero jobs started')
  }
  await button('Start goal').click()
  if (fromTeam) {
    if (resumeDraft) await button('Open source thread').click()
    if (signed) {
      await expect(button('Guide next turn')).toBeVisible()
      await label('Team message').fill(threadGuidance)
      await button(required && !promote ? 'Require check' : 'Guide next turn').click()
      if (promote) {
        await button('Make required').click()
        await shot('01-promote', 'Confirm the saved instruction as a mandatory check')
        await button('Require evidence').click()
        await expect(guideReceipt()).toHaveCount(1)
        const { guides } = inspect().goal
        assert.equal(guides.length, 2)
        assert.equal(guides[1].promotes, guides[0].receipt)
        assert.equal(guides[0].required, undefined)
      }
      await expect(label('Team message')).toHaveText('')
      assert.ok(inspect().goal.feedback.includes(threadGuidance))
      await shot('01-direction', 'Guide the next turn from the original conversation')
    }
    await expect(receipt()).toContainText('Builder approval needed', { timeout: 120000 })
    if (signed) {
      await expect(guideReceipt()).toHaveCount(1)
      await expect(guideReceipt()).toContainText('Awaiting approval')
      await expect(guideReceipt()).toContainText(threadGuidance)
    }
    await shot('01-receipt', 'Original Team thread received the pending Builder decision')
    await receipt().getByRole('button', { name: 'Review handoff' }).click()
  }
  await expect(panel()).toBeVisible({ timeout: 120000 })
  await expect(button('Approve & run')).toBeEnabled()
  const first = inspect()
  if (resumeDraft) {
    assert.equal(first.goal.requestId, draftId)
    assert.deepEqual(inspectDraft(), { jobs: 1, goals: 1, drafts: [] })
    log('The saved draft became one goal and one read-only Lead job with the original request ID.')
  }
  if (fromTeam) {
    assert.deepEqual(
      first.goal.source.messages.map((row) => row.body),
      [observation, testCriterion],
    )
    if (signed) assert.ok(first.goal.proposal.prompt.includes(threadGuidance))
    assert.ok(first.goal.proposal.prompt.includes(observation))
    assert.ok(!first.goal.proposal.prompt.includes(excluded))
  }
  assert.equal(first.jobs.length, 1)
  assert.equal(first.jobs[0].access, 'read-only')
  assert.equal(first.goal.proposal.from, first.goal.steps[0].id)
  await expect(page.getByTitle('Needs review', { exact: true }).locator('small')).toHaveCount(0)
  assert.equal(first.goal.factoryFlow, 'intent-v1')
  const plan = panel().getByRole('region', { name: 'Proposed delivery plan' })
  await expect(plan).toBeVisible()
  await shot('02-compact', 'Review the assignment and permissions before opening the plan')
  await plan.getByRole('button', { name: /Plan and proof/ }).click()
  await expect(plan.getByText('Current behavior', { exact: true })).toBeVisible()
  const witness = plan.getByRole('group', { name: 'Observed command output' })
  await expect(witness).toBeVisible()
  assert.equal(first.goal.steps[0].baseline.phase, 'matched')
  await expect(witness).toContainText(
    first.goal.steps[0].commands[first.goal.steps[0].baseline.command - 1],
  )
  if (!signed) await expect(witness).toContainText('subtotal - discount')
  await shot('02-proposal', 'Lead completed, Builder held before dispatch')
  await button('Full prompt').click()
  assert.equal(await label('Full Builder prompt').textContent(), first.goal.proposal.prompt)
  await button('Full prompt').click()
  await page.reload()
  await button('Team inbox').click()
  const entry = page
    .locator('button')
    .filter({ has: page.locator('.inbox-subject') })
    .filter({ hasText: 'Builder approval' })
  await expect(entry).toHaveCount(1, { timeout: 15000 })
  // Opening the exact handoff from the source discussion already read it.
  if (fromTeam) await expect(button('Mark all read')).toBeDisabled()
  else await button('Mark all read').click()
  await expect(entry).toHaveCount(1)
  await shot('03-inbox', 'Reading messages does not clear the pending decision')
  await entry.click()
  await expect(panel()).toBeVisible()
  await verifyNarrowHandoff()
  await button('Revise handoff').click()
  await label('Builder guidance').fill(guidance)
  await shot('04-guidance', 'Revise instructions in the Team thread')
  await button('Update handoff').click()
  await expect(panel()).toContainText('Updated guidance')
  await expect(button('Approve & run')).toBeEnabled()
  const revised = inspect()
  assert.notEqual(first.goal.proposal.id, revised.goal.proposal.id)
  assert.equal(revised.jobs.length, 1)
  await button('Full prompt').click()
  const prompt = await label('Full Builder prompt').textContent()
  assert.equal(prompt, revised.goal.proposal.prompt)
  assert.ok(prompt.includes(guidance))
  await button('Full prompt').click()
  git('switch', '-qc', 'delivery/discounts')
  await button('Approve & run').click()
  await expect(button('Retry approval')).toBeVisible()
  assert.equal(inspect().jobs.length, 1)
  assert.equal(readFileSync(join(cwd, 'price.mjs'), 'utf8'), source)
  await expect(panel().getByRole('alert')).toContainText('The checkout changed')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await shot('05-drift', 'Branch change blocked an outdated approval')
  await button('Refresh checkout status').click()
  await expect(label('Builder checkout')).toContainText('delivery/discounts')
  await button('Back to review').click()
  await shot('06-verified', 'Updated checkout and proposed assignment')
  await button('Approve & run').click()
  await expect(page.locator('[data-builder=approved]')).toHaveCount(1)
  await nav('Goals')
  await expect
    .poll(() => inspect().goal.status, { timeout: 240000, intervals: [500, 1000, 2000] })
    .not.toBe('running')
  const { goal, jobs } = inspect()
  log('Goal reached ' + goal.status + ' after ' + jobs.length + ' jobs. ' + goal.note)
  assert.deepEqual(
    jobs.map((j) => j.access),
    ['read-only', 'workspace-write', 'read-only', 'read-only'],
  )
  assert.ok(jobs.every((j) => j.outcome === 'completed'))
  assert.equal(goal.decisions[1].job, jobs[1].id)
  assert.equal(goal.steps[1].prompt, prompt)
  assert.equal(goal.decisions[1].proposal, revised.goal.proposal.id)
  assert.equal(git('branch', '--show-current').trim(), 'delivery/discounts')
  log('The only write turn used the exact revised prompt and proposal ID. All four jobs completed.')
  auditConversation(goal.steps)
  if (signed) {
    // Compare with the original commit before running the checkout's tests.
    assert.equal(git('rev-parse', 'HEAD').trim(), baseline)
    assert.equal(git('status', '--porcelain=v1', '-z', '--untracked-files=all'), ' M price.mjs\0')
    assert.equal(
      readFileSync(join(cwd, 'price.test.mjs'), 'utf8'),
      git('show', baseline + ':price.test.mjs'),
    )
    const result = execute(process.execPath, '--test', 'price.test.mjs')
    writeFileSync(join(out, 'checks.txt'), result)
    writeFileSync(join(out, 'delivery.patch'), git('diff'))
    assert.equal(git('diff', '--name-only').trim(), 'price.mjs')
    assert.equal(git('diff', '--cached', '--name-only'), '')
    assert.match(result, /pass 3/)
    log('[Three independent checks](checks.txt) passed. Only [price.mjs](delivery.patch) changed.')
    assert.equal(goal.status, 'review')
    if (required) {
      assert.equal(goal.guides.length, promote ? 2 : 1)
      assert.equal(goal.guides.at(-1).required, true)
      if (promote) {
        assert.equal(goal.guides[1].promotes, goal.guides[0].receipt)
        for (const step of goal.steps.slice(1)) {
          assert.ok(step.prompt.includes('Team check 1 · ' + threadGuidance))
          assert.ok(!step.prompt.includes('Operator guidance: ' + threadGuidance))
        }
      }
      assert.equal(goal.steps[3].criteria[2].state, 'pass')
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          "import {netCents} from './price.mjs';import assert from 'node:assert/strict';assert.equal(netCents(200,199),1)",
        ],
        { cwd, env: { PATH: process.env.PATH } },
      )
      log(
        'Required Team check independently verified. Reviewer evidence: ' +
          goal.steps[3].criteria[2].evidence,
      )
    }
    await expect(button('Review delivery')).toBeVisible({ timeout: 15000 })
    await shot('07-result', 'Goal status after independent verification')
  } else {
    assert.equal(goal.status, 'paused')
    assert.equal(goal.proposal.cycle, 2)
    await expect(panel()).toContainText('Cycle 2', { timeout: 15000 })
    await button('Decline').click()
    await button('Cancel').click()
    assert.equal(inspect().goal.status, 'paused')
    await button('Decline').click()
    await button('Decline & end goal').click()
    await expect.poll(() => inspect().goal.status).toBe('stopped')
    await expect(panel()).toHaveCount(0)
    await shot('07-declined', 'Declining the second cycle stopped all further work')
  }
  await page.reload()
  await nav('Goals')
  await button('Decision history').click()
  await expect(label('Builder decisions')).toContainText('delivery/discounts')
  assert.equal(inspect().goal.decisions[1].checkout.git.commit, git('rev-parse', 'HEAD').trim())
  await shot('08-history', 'Operator decisions persisted after reload')
  assert.equal(inspect().jobs.length, 4)
  if (fromTeam) {
    for (const step of goal.steps) {
      assert.ok(step.prompt.includes(observation))
      assert.ok(step.prompt.includes(testCriterion))
      assert.ok(!step.prompt.includes(excluded))
    }
    await button('Open source thread').click()
    await expect(receipt()).toHaveCount(1)
    await expect(receipt()).toContainText(signed ? 'Ready for review' : 'Stopped')
    if (signed) {
      await expect(guideReceipt()).toHaveCount(1)
      await expect(guideReceipt()).toContainText('In SF-' + goal.steps[1].id + ' brief')
      await expect(guideReceipt()).toContainText(threadGuidance)
      if (required) {
        await expect(guideReceipt()).toContainText('Passed')
        await guideReceipt()
          .getByRole('button', { name: /Review evidence/ })
          .click()
        await expect(guideReceipt()).toContainText(goal.steps[3].criteria[2].evidence)
        const code = 'SF-' + goal.steps[3].id
        const link = guideReceipt().getByRole('button', { name: 'Open cycle 1 Reviewer ' + code })
        await link.scrollIntoViewIfNeeded()
        await shot('09-evidence', 'Inspect the specific Team check after reload')
        await link.click()
        await expect(page.locator('.inspector')).toContainText(code)
        await shot('09-reviewer', 'Follow the evidence to the exact Reviewer transcript')
        await page.getByTitle('Close session', { exact: true }).click()
      }
      log('The guidance receipt survived reload and identified the exact Builder brief.')
    }
    await shot('09-source', 'Return to the original thread and verify one durable status reply')
    if (signed) {
      const code = 'SF-' + goal.steps[1].id
      await guideReceipt()
        .getByRole('button', { name: 'In ' + code + ' brief' })
        .click()
      await expect(page.locator('.inspector')).toContainText(code)
      await shot('09-brief', 'Open the exact Builder transcript from the guidance receipt')
      await page.getByTitle('Close session', { exact: true }).click()
      await receipt().getByRole('button', { name: 'Review delivery' }).click()
      await expect(page.locator('.delivery')).toBeVisible()
      await shot('10-review', 'Review the delivered change from the original conversation')
    }
  }
  assert.deepEqual(errors, [])
  log('Workflow complete.')
}
main()
  .catch(async (error) => {
    log('Failed · ' + error.message.slice(0, 250))
    console.error(error.stack.slice(0, 620))
    await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    process.exitCode = 1
  })
  .finally(async () => {
    await browser?.close()
    server?.close()
    rmSync(root, { recursive: true, force: true })
    if (existsSync(join(out, 'JOURNAL.md'))) require('./workflow-report.cjs')(out)
  })
