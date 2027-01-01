// Opt in with a signed-in Codex CLI. Only Builder can edit the disposable checkout.
const { chromium, expect } = require('@playwright/test')
const { DatabaseSync } = require('node:sqlite')
const {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  realpathSync,
  appendFileSync,
} = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { startFactory } = require('../server/service.ts')
async function main() {
  const operator = process.argv.includes('--operator')
  const team = process.argv.includes('--team')
  assert.ok(!(team && operator), 'Choose a Team run or an operator revision.')
  const feedback =
    'Verify both one-cent boundaries net(500,501) === 0 and net(500,499) === 1 using a local Node assertion. Keep the fix and both files unchanged. Rerun the suite.'
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'factory-revision-')))
  const out = mkdtempSync(join(process.env.FACTORY_EVIDENCE || home, 'revision-'))
  const repo = join(home, 'cart')
  mkdirSync(repo)
  const spec = `import test from 'node:test'
import assert from 'node:assert/strict'
import {net} from './cart.mjs'
test('exact discount',()=>assert.equal(net(500,120),380))
test('excess discount',()=>assert.equal(net(500,600),0))
`
  writeFileSync(
    join(repo, 'cart.mjs'),
    'export const net = (total, discount) => total - discount\n',
  )
  writeFileSync(join(repo, 'cart.test.mjs'), spec)
  process.env.FACTORY_DB = join(home, 'local.sqlite')
  process.env.FACTORY_PROJECTS = ''
  const server = await startFactory(repo, 0, resolve('dist'))
  const start = Date.now()
  const log = (line) => {
    console.log(line)
    appendFileSync(
      join(out, 'JOURNAL.md'),
      Math.round((Date.now() - start) / 1000) + 's · ' + line + '\n\n',
    )
  }
  log('Evidence ' + out)
  let browser, db, page
  try {
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
    page = await browser.newPage({
      viewport: { width: 1280, height: 880 },
      reducedMotion: 'reduce',
    })
    await page.goto(server.url)
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    if (team) {
      await page.getByTitle('Team', { exact: true }).click()
      await page
        .getByLabel('Team message')
        .fill('Please check why excessive discounts can make a cart total negative.')
      await click('Post')
      await click('Plan goal')
    } else {
      await page.getByTitle('Goals', { exact: true }).click()
      await click('New goal')
    }
    await page.getByRole('button', { name: 'Delivery options' }).click()
    await page.getByRole('button', { name: 'Use standard delivery' }).click()
    await page.getByLabel('Goal title').fill('Clamp cart totals')
    await page
      .getByLabel('Desired result')
      .fill(
        'Regression drill. In cycle 1 leave both files unchanged and establish the failing baseline. In cycle 2 the Builder should fix net in cart.mjs only. Never change cart.test.mjs. Each Tester must run exactly node --test cart.test.mjs directly in every cycle. Reviewers independently assess all criteria and use the required CHECK lines. No dependencies, network, git or other files. Keep reports short.',
      )
    await page
      .getByLabel('Success criteria')
      .fill(
        'A 120 discount on 500 leaves 380.\nAn excess discount is clamped at zero and both tests pass.',
      )
    await page.getByRole('switch', { name: /Allow Builder to edit/ }).click()
    const review = page.getByRole('switch', { name: 'Review Builder handoffs' })
    await expect(review).toBeChecked()
    await review.click()
    if (operator) {
      await page.getByLabel('Maximum cycles').click()
      await page.getByRole('option', { name: '3', exact: true }).click()
    }
    await click('Start goal')
    db = new DatabaseSync(process.env.FACTORY_DB, { readOnly: true })
    const read = () => JSON.parse(db.prepare('SELECT body FROM goals').get()?.body || 'null')
    let last = ''
    const waitForReview = async (cycle) =>
      expect
        .poll(
          async () => {
            const goal = read()
            if (!goal) return false
            const key = goal.status + '-' + goal.cycle + '-' + goal.steps.length
            if (key !== last) {
              last = key
              log(goal.note + (team ? ' [Team](' : ' [Goals](') + key + '.png)')
              await page.waitForTimeout(1300)
              await page.screenshot({ path: join(out, key + '.png') })
            }
            return goal.status !== 'running' && (goal.cycle >= cycle || goal.status !== 'review')
          },
          { timeout: 360000, intervals: [500, 1000] },
        )
        .toBe(true)
    await waitForReview(2)
    if (operator) {
      assert.equal(read().status, 'review')
      await click('Review delivery')
      await page.getByLabel('Review notes', { exact: true }).fill(feedback)
      await click('Request changes')
      await click('Review revision in Goals')
      await expect(page.getByLabel('Revision handoff')).toContainText(feedback)
      await page.screenshot({ path: join(out, 'operator.png') })
      log('[Operator requested boundary checks](operator.png)')
      await click('Start revision')
      await waitForReview(3)
    }
    const goal = read()
    const jobs = db.prepare('SELECT access,outcome FROM jobs').all()
    const steps = goal.steps
    writeFileSync(
      join(out, 'checks.json'),
      JSON.stringify(
        steps.map(({ role, cycle, criteria, suites, verification, recheck }) => ({
          recheck,
          role,
          cycle,
          criteria,
          suites,
          verification,
        })),
        null,
        2,
      ),
    )
    assert.equal(goal.status, 'review', goal.note)
    assert.equal(jobs.length, operator ? 10 : 7)
    assert.equal(jobs.filter((j) => j.access === 'workspace-write').length, operator ? 3 : 2)
    assert.ok(steps[2].failed)
    assert.equal(steps[3].criteria[1].state, 'fail')
    assert.match(steps[4].prompt, /Criterion 2 ·/)
    const failure = steps[2].suites.find((suite) => suite.state === 'failed')
    assert.ok(failure?.excerpt)
    assert.deepEqual(failure.cases, ['excess discount'])
    assert.ok(
      steps[5].suites.some(
        (s) =>
          s.command === failure.command &&
          s.state === 'passed' &&
          s.cases?.includes('excess discount'),
      ),
    )
    log('The original named failure, excess discount, passed in the independent Tester rerun.')
    for (const step of [steps[4], steps[5]]) {
      assert.ok(step.prompt.includes('Failure output · SF-' + steps[2].id))
      assert.ok(step.prompt.includes(JSON.stringify(failure.excerpt)))
    }
    log('Builder and Tester received the original failed assertion and source session.')
    assert.ok(
      steps[5].suites.some(
        (s) =>
          s.state === 'passed' &&
          steps[2].suites.some((f) => f.state === 'failed' && f.command === s.command),
      ),
    )
    assert.ok(steps[6].criteria.every((c) => c.state === 'pass'))
    for (const step of steps.slice(4, 7)) {
      assert.equal(step.recheck.reviewJob, steps[3].job)
      assert.ok(step.recheck.numbers.includes(2))
    }
    if (team) {
      const article = page.getByRole('article', { name: 'Delivery · Clamp cart totals' })
      await article.getByText(/Review history ·/).click()
      const history = article.getByLabel('Criterion 2 history')
      await expect(history).toContainText(steps[3].criteria[1].evidence)
      await expect(history).toContainText(steps[6].criteria[1].evidence)
      await history.scrollIntoViewIfNeeded()
      await page.screenshot({ path: join(out, 'trail.png') })
      await history.getByRole('button', { name: steps[4].agent + ' · SF-' + steps[4].id }).click()
      const panel = page.getByLabel('Review feedback in this brief')
      await expect(panel).toContainText(steps[3].criteria[1].evidence)
      await panel.scrollIntoViewIfNeeded()
      await page.screenshot({ path: join(out, 'brief.png') })
      log(
        '[Team review history](trail.png) and [Builder feedback](brief.png) matched the recorded reviews.',
      )
    }
    if (operator) {
      for (const s of steps.slice(7)) assert.ok(s.prompt.includes(feedback))
      assert.equal(steps[9].criteria[2].state, 'pass')
      assert.ok(steps[9].criteria[2].evidence.trim())
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          "import {net} from './cart.mjs';import assert from 'node:assert/strict';assert.equal(net(500,501),0);assert.equal(net(500,499),1)",
        ],
        { cwd: repo, env: { PATH: process.env.PATH } },
      )
      log('Human check passed. Both one-cent boundaries independently verified.')
    }
    assert.equal(readFileSync(join(repo, 'cart.test.mjs'), 'utf8'), spec)
    const output = execFileSync(process.execPath, ['--test', 'cart.test.mjs'], {
      cwd: repo,
      encoding: 'utf8',
      env: { PATH: process.env.PATH },
    })
    writeFileSync(join(out, 'independent.txt'), output)
    assert.match(output, /pass 2/)
    log(
      jobs.length +
        ' jobs. Original criteria met after revision. Independent rerun passed both unchanged tests.',
    )
  } finally {
    db?.close()
    await browser?.close()
    server.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
