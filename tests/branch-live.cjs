const { openView } = require('./fixtures/openView.ts')
// pnpm build, then node --experimental-strip-types tests/branch-live.cjs.
// --signed-in spends two Codex turns. All branches and edits live in a disposable checkout.
const { chromium, expect } = require('@playwright/test')
const { default: AxeBuilder } = require('@axe-core/playwright')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const {
  mkdtempSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
  rmSync,
} = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { startFactory } = require('../server/service.ts')
const { DatabaseSync } = require('node:sqlite')

// Add --repair for the worktree handoff. With --signed-in this adds four real goal turns.
const repair = process.argv.includes('--repair')
const signed = process.argv.includes('--signed-in')
const desktop = process.argv.includes('--desktop')
if (desktop && (!repair || !process.argv.includes('--new-files') || signed))
  throw Error('Use --desktop with --repair --new-files and the local fixture.')
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'sf-branch-')))
const project = join(temp, 'checkout')
mkdirSync(project)
const base = resolve(process.env.FACTORY_EVIDENCE || tmpdir())
mkdirSync(base, { recursive: true })
const out = mkdtempSync(join(base, signed ? 'signed-' : 'fixture-'))
console.log(out)
process.env.FACTORY_DB = join(temp, 'qa.sqlite')
process.env.FACTORY_PROJECTS = ''
const started = Date.now()
function log(text) {
  const line = Math.round((Date.now() - started) / 100) / 10 + 's · ' + text
  appendFileSync(join(out, 'JOURNAL.md'), line + '\n\n')
  console.log(line)
}
let browser, page, service
const errors = [],
  starts = []
const button = (name) => page.getByRole('button', { name, exact: true })
async function shot(id, text) {
  await page.screenshot({ path: join(out, id + '.png') })
  log('[' + text + '](' + id + '.png)')
}
function git(...args) {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=QA',
      '-c',
      'user.email=qa@example.invalid',
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    {
      cwd: project,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      encoding: 'utf8',
    },
  ).trim()
}
async function boot() {
  service = await startFactory(
    project,
    0,
    resolve('dist'),
    signed ? 'codex' : resolve('tests/fixtures/codex'),
    0,
    join(temp, 'worktrees'),
  )
  await page.goto(service.url)
  await openView(page, 'Working tree')
  await button('Compare branch').click()
}
async function audit() {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  for (const v of violations) {
    const issue = [page.viewportSize().width, v.id, v.nodes[0]?.target, v.nodes[0]?.failureSummary]
    console.error(JSON.stringify(issue))
    errors.push(issue)
  }
  for (const dialog of await page.getByRole('dialog').all()) {
    assert.equal(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth), 0)
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
}
async function run() {
  writeFileSync(
    join(out, 'JOURNAL.md'),
    '# Branch review · ' +
      (signed ? 'Signed-in Codex' : 'Local fixture') +
      ' · ' +
      new Date().toISOString() +
      '\n\n',
  )
  git('init', '-q', '-b', 'main')
  const file = join(project, 'discount.mjs')
  const original = 'export const price = (cents, rebate) => Math.max(0, cents - rebate)\n'
  writeFileSync(file, original)
  git('add', 'discount.mjs')
  if (repair) {
    writeFileSync(
      join(project, 'discount.test.mjs'),
      `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { price } from './discount.mjs'
test('excess',()=>assert.equal(price(500,700),0))
test('equal',()=>assert.equal(price(500,500),0))
test('positive',()=>assert.equal(price(500,100),400))
`,
    )
    git('add', 'discount.test.mjs')
  }
  git('commit', '-qm', 'Keep totals nonnegative')
  const ancestor = git('rev-parse', 'HEAD')
  git('switch', '-q', '-c', 'feature/discount')
  const regression = 'export const price = (cents, rebate) => cents - rebate\n'
  writeFileSync(file, regression)
  git('commit', '-qam', 'Simplify discount arithmetic')
  writeFileSync(join(project, 'receipt.md'), 'One row per item.\n')
  git('add', 'receipt.md')
  git('commit', '-qm', 'Explain receipt format')
  const head = git('rev-parse', 'HEAD')
  git('switch', '-q', 'main')
  writeFileSync(join(project, 'catalog.md'), 'Catalog reference.\n')
  git('add', 'catalog.md')
  git('commit', '-qm', 'Update catalog docs')
  const tip = git('rev-parse', 'HEAD')
  git('switch', '-q', 'feature/discount')
  // A local repair masks the committed bug. The reviewer must inspect Git objects.
  writeFileSync(file, original)
  const status = git('status', '--porcelain')
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  const context = await browser.newContext({
    viewport: { width: 1280, height: 810 },
    reducedMotion: 'reduce',
  })
  page = await context.newPage()
  page.setDefaultTimeout(15000)
  const dismiss = page
    .locator('.team-toast')
    .getByRole('button', { name: 'Dismiss notification', exact: true })
  await page.addLocatorHandler(dismiss, () => dismiss.click())
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.postDataJSON())
  })
  await boot()
  await expect(page.getByText('2 ahead · 1 behind')).toBeVisible()
  await button('Mark reviewed').click()
  await expect(button('Reviewed')).toHaveAttribute('aria-pressed', 'true')
  await expect(button('View catalog.md')).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Select discount.mjs' }).click()
  await button('Refresh branches').click()
  await expect(page.getByRole('checkbox', { name: 'Select discount.mjs' })).toBeChecked()
  await expect(button('Reviewed')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('diffs-container')).toBeVisible()
  await audit()
  await shot('01-changes', 'Divergent histories, two changes and one selected path')
  await page.getByRole('tab', { name: 'Commits' }).click()
  await expect(page.getByText('Simplify discount arithmetic')).toBeVisible()
  await audit()
  await shot('02-history', 'The two commits unique to the feature branch')
  await page.getByRole('tab', { name: 'Files' }).click()
  await page.setViewportSize({ width: 320, height: 740 })
  await audit()
  await shot('03-narrow', 'Branch review at 320 px')
  await button('Discuss in Team').click()
  const note =
    'Review only the pinned committed discount.mjs change. Builder, compare the specified ancestor and head using git diff, and give one example of a regression. Reviewer, independently verify using git show at head and give a concrete failing regression test. Ignore local working tree and index changes. Read-only Git commands only. No network. Each answer under 70 words.'
  await page.getByLabel('Message', { exact: true }).fill(note)
  await audit()
  await shot('04-message', 'Scoped Team post preview with no code')
  await page.setViewportSize({ width: 1280, height: 810 })
  await button('Post to Team').click()
  await button('Discuss thread').click()
  const topic = await page.getByLabel('Discussion topic').inputValue()
  for (const expected of [head, ancestor, tip, 'discount.mjs']) assert.ok(topic.includes(expected))
  assert.ok(!topic.includes('receipt.md') && !topic.includes('Math.max'))
  await page.getByLabel('Turn limit', { exact: true }).click()
  await page.getByRole('option', { name: '2', exact: true }).click()
  await expect(button('Run 2 read-only turns')).toBeEnabled()
  await shot('05-confirm', 'Full Git identities and selected path in the prompt')
  assert.equal(starts.length, 0)
  await button('Run 2 read-only turns').click()
  await page
    .getByText(/Discussion finished after 2 turns/)
    .first()
    .waitFor({ timeout: 180000 })
  await expect(page.getByText(/Discussion finished after 2 turns/).first()).toBeInViewport()
  await expect(page.locator('.team-channels .unread-count')).toHaveCount(0)
  await page.evaluate(() => window.__factoryFlushWrites())
  assert.deepEqual(
    starts.map((x) => x.access),
    ['read-only', 'read-only'],
  )
  assert.equal(starts[0].session.profileId, 'build')
  assert.equal(starts[1].session.profileId, 'review')
  for (const [index, request] of starts.entries()) {
    assert.ok(request.session.handoff.attempt?.trim())
    assert.ok(request.session.handoff.discussion?.trim())
    assert.equal(request.session.handoff.limit, 2)
    assert.equal(request.session.handoff.turn, index + 1)
    assert.ok(request.origin.reporter)
    assert.ok(request.session.title.startsWith(request.origin.reporter + ' · '))
  }
  assert.equal(starts[1].session.handoff.discussion, starts[0].session.handoff.discussion)
  assert.notEqual(starts[1].session.handoff.attempt, starts[0].session.handoff.attempt)
  assert.ok(Number.isInteger(starts[0].origin.source))
  assert.equal(starts[1].session.handoff.previous, starts[0].origin.source)
  const author = starts[0].origin.reporter
  assert.ok(author)
  assert.equal(starts[1].session.handoff.from, author)
  assert.ok(starts.every((r) => r.prompt.includes(head) && r.prompt.includes(ancestor)))
  await shot('06-review', 'Builder and Reviewer report to the same thread')
  await page.goto('about:blank')
  service.close()
  service = undefined
  await boot()
  await page.getByRole('checkbox', { name: 'Select discount.mjs' }).click()
  await button('Open Team thread').click()
  await button('View comparison').click()
  await expect(page.getByRole('checkbox', { name: 'Select discount.mjs' })).toBeChecked()
  await expect(page.locator('diffs-container')).toBeVisible()
  await expect(page.locator('diffs-container')).toContainText('Math.max')
  await shot('07-reopen', 'Selection restored from the saved thread after a service restart')
  await button('Open Team thread').click()
  assert.equal(git('status', '--porcelain'), status)
  assert.equal(readFileSync(file, 'utf8'), original)
  assert.equal(git('rev-parse', 'HEAD'), head)
  // Reproduce the numerical claim independently. Only execute the two exact
  // programs constructed by this test, never Git or agent-supplied content.
  for (const [commit, source, expected] of [
    [ancestor, original, 0],
    [head, regression, -200],
  ]) {
    assert.equal(git('show', commit + ':discount.mjs'), source.trim())
    const result = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', source + 'console.log(price(500, 700))'],
      { encoding: 'utf8' },
    )
    assert.equal(Number(result.trim()), expected)
    log('Verified price(500, 700) at ' + commit.slice(0, 10) + ' returned ' + expected + '.')
  }
  if (repair) {
    assert.equal(starts[1].session.profileRole, 'Reviewer')
    await require('./isolated-fix.cjs')({
      reviewer: starts[1].origin.reporter,
      builder: author,
      page,
      button,
      audit,
      shot,
      log,
      head,
      signed,
      out,
      git,
      original,
      regression,
    })
    assert.equal(git('status', '--porcelain'), status)
    assert.equal(readFileSync(file, 'utf8'), original)
    assert.equal(git('rev-parse', 'HEAD'), head)
  } else {
    git('branch', '-f', 'main', ancestor)
    await button('View comparison').click()
    await expect(page.getByText('Saved comparison is out of date')).toBeVisible()
    await shot('08-stale', 'Moved base rejected without widening the saved review')
  }
  assert.deepEqual(errors, [])
  assert.equal(starts.length, 2)
  const db = new DatabaseSync(process.env.FACTORY_DB, { readOnly: true })
  try {
    const jobs = db.prepare('SELECT outcome,access FROM jobs').all()
    assert.equal(jobs.length, 2)
    assert.ok(jobs.every((j) => j.access === 'read-only' && j.outcome === 'completed'))
  } finally {
    db.close()
  }
  log(
    'Two read-only turns completed. The local repair survived and the service restart launched no jobs.',
  )
  if (desktop) {
    await browser.close()
    browser = page = undefined
    service.close()
    service = undefined
    await require('./repair-desktop.cjs')({ temp, project, out, log })
  }
  log('Workflow complete.')
}
run()
  .catch(async (e) => {
    log('Failed · ' + e.message.slice(0, 440))
    console.error(e.stack?.slice(0, 900))
    await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    process.exitCode = 1
  })
  .finally(async () => {
    await browser?.close()
    service?.close()
    require('./workflow-report.cjs')(out)
    rmSync(temp, { recursive: true, force: true })
  })
