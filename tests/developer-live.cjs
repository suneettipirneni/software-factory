// Opt-in only. Runs two real Codex turns in a disposable Git worktree.
// Keep the journal outside the working directory and never record account settings.
const {
  measureFrames,
  sampleFloor,
  observeTurn,
  repairInstructions,
} = require('./workflow-metrics.ts')
const { _electron } = require('@playwright/test')
const {
  existsSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
  realpathSync,
} = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-engineering-')))
const evidence = resolve(process.env.FACTORY_EVIDENCE || root)
mkdirSync(evidence, { recursive: true })
const out = mkdtempSync(join(evidence, 'run-'))
const base = join(root, 'current', 'ledger'),
  sibling = join(root, 'other', 'ledger'),
  work = join(root, 'repair')
const file = (name, value) => writeFileSync(join(out, name), value)
const start = Date.now()
const journal = (text) => {
  const line = Math.round((Date.now() - start) / 1000) + 's · ' + text
  console.log(line)
  appendFileSync(join(out, 'JOURNAL.md'), line + '\n\n')
}
const git = (cwd, ...args) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Factory QA',
      '-c',
      'user.email=qa@example.test',
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    },
  )
const leaf = 'ledger.mjs'
const tests = 'ledger.test.mjs'
function setup() {
  for (const cwd of [base, sibling]) {
    mkdirSync(cwd, { recursive: true })
    git(cwd, 'init', '-q', '-b', 'main')
    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({ private: true, scripts: { test: 'node --test ledger.test.mjs' } }),
    )
    writeFileSync(
      join(cwd, leaf),
      'export function netCents(price, discount) {\n  return price - discount\n}\n',
    )
    writeFileSync(
      join(cwd, tests),
      "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { netCents } from './ledger.mjs'\ntest('normal discount',()=>assert.equal(netCents(100,10),90))\ntest('discount cannot create debt',()=>assert.equal(netCents(100,110),0))\n",
    )
    git(cwd, 'add', '.')
    git(cwd, 'commit', '-qm', 'Add reproducible checkout regression')
  }
  git(base, 'worktree', 'add', '-qb', 'repair/net-cents', work, 'HEAD')
  writeFileSync(
    join(base, leaf),
    '// Unsaved local edit\n' + readFileSync(join(base, leaf), 'utf8'),
  )
}
// Run the contract independently of the tests Codex can edit. Only the QA
// worktree is readable by this child and no write or subprocess grants are needed.
function checkContract(cwd, step) {
  const program = `
    import assert from 'node:assert/strict'
    import { netCents } from './ledger.mjs'
    let cases = 0
    for (const price of [0,1,10,100,499,9999]) {
      for(const discount of [0,1,5,price,price+1,price+500]){
        assert.equal(netCents(price,discount), Math.max(0,price-discount))
        cases++
      }
    }
    console.log(cases + ' discount checks passed')
  `
  const output = execFileSync(
    process.execPath,
    ['--permission', '--allow-fs-read=' + cwd, '--input-type=module', '-e', program],
    { cwd, encoding: 'utf8', timeout: 10000, env: { PATH: process.env.PATH } },
  )
  assert.match(output, /36 discount checks passed/)
  file(step + '-contract.txt', output)
  journal('[' + step + ' · 36 independent discount checks passed](' + step + '-contract.txt)')
}
function verify(expected) {
  let log
  try {
    log = execFileSync(process.execPath, ['--test', tests], { cwd: work, encoding: 'utf8' })
  } catch (err) {
    log = err.stdout
  }
  file(expected + '.txt', log)
  assert.match(log, expected === 'baseline' ? /fail 1/ : /fail 0/)
  if (expected === 'baseline') assert.match(log, /-10 !== 0/)
  else checkContract(work, expected)
  if (expected === 'retested') {
    assert.match(log, /pass [3-9]/)
    assert.match(readFileSync(join(work, tests), 'utf8'), /netCents\(\s*(\d+)\s*,\s*\1\s*\)/)
  }
}
console.log('Evidence', out, 'Scratch', root)
file(
  'JOURNAL.md',
  '# Factory developer workflow • ' +
    new Date().toISOString() +
    '\n\n' +
    process.platform +
    ' ' +
    process.arch +
    ' Electron, signed-in Codex, local fixture. Screenshots use disposable project data.\n\n',
)
const executablePath = resolve(
  process.argv[2] || 'release/mac-arm64/Factory.app/Contents/MacOS/Factory',
)
let app, p
const rendererErrors = []
async function boot() {
  app = await _electron.launch({
    executablePath,
    args: ['--user-data-dir=' + join(root, 'profile')],
    env: {
      ...process.env,
      FACTORY_WORKSPACE: base,
      FACTORY_PROJECTS: sibling,
      FACTORY_WORKTREES: join(root, 'deliveries'),
      FACTORY_DB: join(root, 'qa.sqlite'),
    },
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(12000)
  // A review notification can arrive after the terminal status sample and
  // cover Changes. Dismiss only this toast when the next action is attempted.
  const dismiss = p.locator('.team-toast').getByRole('button', {
    name: 'Dismiss notification',
    exact: true,
  })
  await p.addLocatorHandler(dismiss, () => dismiss.click())
  p.on('pageerror', (err) => {
    rendererErrors.push(err.message)
    journal('Renderer error · ' + err.message.slice(0, 150))
  })
  await enterFloor()
  assert.equal(await p.evaluate(() => typeof window.require), 'undefined')
}
const title = (name) => p.getByTitle(name, { exact: true })
const button = (name) => p.getByRole('button', { name, exact: true })
const label = (name) => p.getByLabel(name, { exact: true })
const tab = (name) => p.getByRole('tab', { name, exact: true })
async function shot(name, description) {
  await p.waitForTimeout(330)
  await p.screenshot({ path: join(out, name + '.png') })
  journal('[' + description + '](' + name + '.png)')
}
// A new desktop profile opens Welcome. A restored checkout can already be
// on the floor. Wait for the current page before deciding whether to navigate.
async function enterFloor() {
  const welcome = button('Open Factory floor')
  const ready = p.locator('.floor.ready')
  await welcome.or(ready).waitFor({ timeout: 30000 })
  if (await welcome.isVisible()) await welcome.click()
  await ready.waitFor({ timeout: 30000 })
}
async function switchTo(dir) {
  await title('Projects & worktrees').first().click()
  const row = p.locator('.checkout-list button').filter({ hasText: dir })
  await row.waitFor()
  assert.equal(await row.count(), 1)
  await Promise.all([p.waitForEvent('domcontentloaded', { timeout: 25000 }), row.click()])
  await enterFloor()
  await title('Projects & worktrees').first().click()
  assert.equal(await p.locator('.checkout-list [data-current=true]').getAttribute('title'), dir)
  await p.keyboard.press('Escape')
}
async function waitTurn(prefix) {
  const finish = await measureFrames(p)
  try {
    await followTurn(prefix)
  } finally {
    // A renderer crash may prevent collection. Preserve the original failure.
    const result = await finish().catch(() => ({ phase: 'unobserved' }))
    if (result.phase === 'sampled') {
      const { samples, p50, p95, max, over100ms, interruptions } = result
      journal(
        prefix +
          ' · ' +
          samples +
          ' visible frame intervals · median ' +
          p50 +
          ' ms · p95 ' +
          p95 +
          ' ms · max ' +
          max +
          ' ms · ' +
          over100ms +
          ' over 100 ms · ' +
          interruptions +
          ' background interruptions',
      )
    } else journal(prefix + ' · No visible frame timing samples')
  }
}
async function followTurn(prefix) {
  const began = Date.now()
  const finish = began + 210000
  let review = { phase: 'following' }
  let sync = { phase: 'matched' }
  let prior = '',
    captured = new Set(),
    lengths = new Set(),
    animation = 0,
    positions = new Set()
  while (Date.now() < finish) {
    const row = await p.evaluate(() => ({
      stage: document.querySelector('.inspector .status')?.innerText,
      length: [...document.querySelectorAll('.log .prose-text')].reduce(
        (s, n) => s + n.textContent.length,
        0,
      ),
      animation: document.querySelectorAll('.log [data-sd-animate]').length,
      worker: document.querySelector('.floor canvas')?.dataset.worker,
    }))
    if (row.stage) {
      review = observeTurn(review, row.stage)
      if (review.phase === 'ended') {
        const log = await p.locator('.log').innerText()
        file(prefix + '-transcript.txt', log)
        const detail = log
          .split('\n')
          .findLast((line) => /^Review (blocked|stalled|failed|stopped)\b/.test(line.trim()))
        appendFileSync(
          join(out, prefix + '.jsonl'),
          JSON.stringify({
            elapsedMs: Date.now() - began,
            ...row,
            sync: 'not-applicable',
            reason: review.reason,
            detail,
          }) + '\n',
        )
        journal(
          prefix +
            ' · [Timeline](' +
            prefix +
            '.jsonl) · [Transcript](' +
            prefix +
            '-transcript.txt)',
        )
        throw Error([prefix + ' ended early', review.reason, detail].filter(Boolean).join(' · '))
      }
      // Explicitly exercise operator review after successful automatic filing.
      if (review.phase === 'reopening') {
        await shot(prefix + '-completed', prefix + ' · Automatically filed before operator review')
        await tab('Review').click()
        await button('Reopen for review').click()
        await p
          .locator('.inspector .status')
          .filter({ hasText: /^In review$/ })
          .waitFor()
        await tab('Transcript').click()
        sync = { phase: 'matched' }
        continue
      }
      lengths.add(row.length)
      if (row.worker) positions.add(row.worker.split(':').slice(1).join(':'))
      animation = Math.max(animation, row.animation)
      const v = JSON.stringify(row)
      const elapsedMs = Date.now() - began
      sync = sampleFloor(sync, row.stage, row.worker, elapsedMs)
      if (prior !== v || sync.phase === 'stalled')
        appendFileSync(
          join(out, prefix + '.jsonl'),
          JSON.stringify({ elapsedMs, ...row, sync: sync.phase }) + '\n',
        )
      prior = v
      if (sync.phase === 'stalled')
        throw Error(
          'Floor stayed at ' + sync.observed + ' while the inspector showed ' + sync.expected,
        )
      if (!captured.has(row.stage)) {
        captured.add(row.stage)
        await shot(prefix + '-' + row.stage.replace(/\W+/g, '-'), prefix + ' · ' + row.stage)
      }
      if (review.phase === 'reviewing' && sync.phase === 'matched') {
        const log = await p.locator('.log').innerText()
        file(prefix + '-transcript.txt', log)
        journal(
          prefix +
            ' · ' +
            lengths.size +
            ' distinct text lengths, peak ' +
            animation +
            ' animated spans, ' +
            positions.size +
            ' worker positions. [Timeline](' +
            prefix +
            '.jsonl) · [Transcript](' +
            prefix +
            '-transcript.txt)',
        )
        assert.ok(positions.size > 1, 'Expected worker movement on the factory floor')
        assert.ok(lengths.size > 1, 'Expected streaming transcript')
        return
      }
    }
    await p.waitForTimeout(160)
  }
  throw Error('No terminal review within 210s')
}
async function main() {
  setup()
  verify('baseline')
  journal('Reproduced a negative checkout total. [One passing and one failing test](baseline.txt).')
  await boot()
  await title('Projects & worktrees').first().click()
  await p.locator('.checkout-list button').nth(2).waitFor()
  await shot('01-projects', 'Distinguish two ledger repositories and the repair worktree')
  await p.keyboard.press('Escape')
  await switchTo(work)
  await title('Team').click()
  await label('Team message').fill(
    'Checkout defect · Stop over-discounted orders from creating debt. Reproduce, repair netCents and verify with node --test. Preserve existing behavior for normal discounts.',
  )
  await p.getByRole('button', { name: /^Post( only)?$/ }).click()
  await shot('02-planning', 'Team brief in the repair checkout')
  const brief = p.locator('.team-message').filter({ hasText: 'Checkout defect' })
  await brief.hover()
  await brief.getByTitle('Delegate with thread context').click()
  await p
    .getByRole('group', { name: 'Team delegation' })
    .getByText('Your message', { exact: true })
    .waitFor()
  await tab('Codex').click()
  await label('Session title').fill('Clamp checkout discounts')
  const instructions = label('Instructions')
  assert.match(await instructions.inputValue(), /Checkout defect/)
  await instructions.fill(repairInstructions + '\n\n' + (await instructions.inputValue()))
  await label('Access').click()
  await p.getByRole('option', { name: 'Workspace write' }).click()
  await shot('03-launch', 'Explicit workspace write on the disposable checkout')
  const reporter = (await label('Codex agent').innerText()).trim()
  assert.ok(reporter, 'Expected a named agent at launch')
  await button('Run with Codex').click()
  await title('Session actions').click()
  await p.getByText('Follow on factory floor', { exact: true }).click()
  await p.locator('.floor.ready').waitFor()
  await waitTurn('04-builder')
  verify('fixed')
  const patch = git(work, 'diff')
  file('repair.patch', patch)
  assert.equal(git(work, 'diff', '--name-only').trim(), leaf)
  assert.equal(git(work, 'diff', '--cached', '--name-only'), '')
  assert.equal(git(work, 'rev-parse', 'HEAD'), git(base, 'rev-parse', 'HEAD'))
  assert.match(readFileSync(join(base, leaf), 'utf8'), /^\/\/ Unsaved local edit/)
  assert.equal(git(sibling, 'status', '--porcelain'), '')
  journal(
    'Confirmed the [repair](repair.patch) with [independent tests](fixed.txt). Primary edits and sibling repository intact.',
  )
  await tab(/Changes/).click()
  await button('Comment').first().click()
  await label('Review comment').fill(
    'Add an exact-boundary test for a discount equal to price in ledger.test.mjs. Run node --test ledger.test.mjs again. Do not commit.',
  )
  await button('Save comment').click()
  const reviewedPatch = p
    .locator('.change-reader section')
    .filter({ hasText: 'exact-boundary' })
    .first()
  await reviewedPatch.getByRole('button', { name: 'Mark reviewed', exact: true }).click()
  const patchId = await reviewedPatch.getAttribute('data-patch-id')
  assert.match(patchId, /^[0-9a-f]{64}$/)
  await shot('05-comment', 'Reviewer requested missing boundary coverage')
  await tab('Review').click()
  await button('View patch').first().click()
  await p
    .locator('.change-reader section[data-target=true][data-patch-id="' + patchId + '"]')
    .waitFor()
  await shot('05-location', 'Returned from the review thread to the original reviewed patch')
  await tab('Review').click()
  assert.ok(await button('Approve delivery').isDisabled())
  await button('Request changes').click()
  await button('Continue in transcript').click()
  await button('Use notes').click()
  assert.match(await label('Message').inputValue(), /exact-boundary/)
  await label('Send to Codex').click()
  await p
    .locator('.inspector .status')
    .filter({ hasNotText: /In review|Changes requested/ })
    .waitFor()
  await waitTurn('06-revision')
  verify('retested')
  const full = git(work, 'diff')
  assert.deepEqual(git(work, 'diff', '--name-only').trim().split('\n').sort(), [leaf, tests])
  assert.equal(git(work, 'diff', '--cached', '--name-only'), '')
  assert.equal(git(work, 'rev-parse', 'HEAD'), git(base, 'rev-parse', 'HEAD'))
  file('delivery.patch', full)
  execFileSync('git', ['apply', '--check', join(out, 'delivery.patch')], { cwd: sibling })
  journal(
    'Verified a new test and [passing suite](retested.txt). [Delivery patch](delivery.patch) applies cleanly to independent baseline.',
  )
  await tab(/Changes/).click()
  await p
    .locator('.revision-bar')
    .filter({ hasText: /1\/\d+ reviewed/ })
    .waitFor()
  await button('Filter patch revisions').click()
  await p.getByRole('menuitemradio', { name: /Unreviewed/ }).click()
  await button('Mark reviewed').first().waitFor()
  assert.equal(await p.locator('[data-patch-id="' + patchId + '"]').count(), 0)
  await shot('06-new-file', 'Review mark survived the follow-up. Only unreviewed patches appear.')
  await tab('Review').click()
  await button('Resolve').first().click()
  await label('Acceptance check').fill('No debt, ordinary and exact-boundary discounts verified')
  await label('Add check').click()
  await p.locator('.check-row label').last().click()
  await label('Evidence').fill(
    'Independent node --test ledger.test.mjs passed. Git apply --check passed on a clean baseline.',
  )
  const failure = label('Failure disposition')
  if (await failure.isVisible())
    await failure.fill(
      'The baseline failure was reproduced before the repair and now passes on the same fixture.',
    )
  await shot('07-review', 'Operator checks evidence and thread resolution')
  await button('Approve delivery').click()
  await p.locator('.inspector').waitFor({ state: 'hidden' })
  await title('Friction').click()
  await p
    .locator('.friction-report')
    .getByText('Reported by ' + reporter, { exact: true })
    .first()
    .waitFor()
  const reported = await p.locator('.friction-report > strong').first().innerText()
  assert.ok(reported.trim())
  await shot('08-notice', 'Agent notice and suggested follow-up')
  await title('Team').click()
  await p.locator('.team-channels button').filter({ hasText: 'friction' }).first().click()
  await p.locator('.team-message').filter({ hasText: reported }).first().waitFor()
  await p.locator('.team-message [data-work=Open]').first().waitFor()
  await shot('09-team', 'Agent notice routed to the friction channel')
  await button('View friction').first().click()
  await button('Record resolution').first().click()
  await label('Resolution notes').fill('Verified all three discount cases on the repair worktree.')
  await button('Save resolution').click()
  await button('Queue fix').first().click()
  await button('Resolve').first().click()
  await title('Working tree').click()
  await p.locator('.tree-caption').first().waitFor()
  await button('Select tracked').click()
  await button('Export patch').click()
  await p.getByText(/Review each selected text patch first/).waitFor()
  assert.equal(await button('Verify and download').count(), 0)
  await p.keyboard.press('Escape')
  for (const name of [leaf, tests]) {
    await label('View unstaged ' + name).click()
    await button('Mark reviewed').click()
    await button('Reviewed').waitFor()
  }
  await shot('10-tree', 'Tracked changes reviewed against Git')
  await button('Export patch').click()
  await shot('10-export', 'Export after reviewing both files')
  const dest = join(out, 'factory.patch')
  await app.evaluate(({ session }, dest) => {
    session.defaultSession.once('will-download', (_, item) => item.setSavePath(dest))
  }, dest)
  await button('Verify and download').click()
  for (let n = 0; n < 100 && !existsSync(dest); n++) await p.waitForTimeout(100)
  const exported = readFileSync(dest, 'utf8')
  assert.equal(exported, git(work, 'diff', '--full-index'))
  execFileSync('git', ['apply', '--check', dest], { cwd: sibling })
  assert.equal(git(work, 'diff'), full)
  journal(
    'The [desktop download](factory.patch) matches git diff and applies to the independent baseline. Unreviewed exports blocked.',
  )
  await button('Export patch').click()
  await tab('New worktree').click()
  await label('New branch').fill('delivery/net-cents')
  await shot('10-transfer', 'Reviewed selection ready for delivery on a separate branch')
  const response = p.waitForResponse(
    (r) => r.url().endsWith('/api/projects') && r.request().postDataJSON().action === 'transfer',
  )
  await button('Create and stage').click()
  const transferred = await (await response).json()
  assert.equal(transferred.transfer?.phase, 'staged', transferred.error)
  const target = transferred.choices.find((c) => c.id === transferred.selected)
  assert.ok(target.path.startsWith(join(root, 'deliveries') + '/'))
  assert.equal(git(target.path, 'rev-parse', 'HEAD'), git(work, 'rev-parse', 'HEAD'))
  assert.equal(git(target.path, 'diff', '--cached', '--full-index'), exported)
  assert.equal(git(target.path, 'diff'), '')
  assert.equal(git(work, 'diff'), full)
  assert.equal(git(work, 'diff', '--cached'), '')
  await button('Open worktree').waitFor()
  await shot('10-staged', 'Verified new branch with unchanged original worktree')
  await Promise.all([p.waitForEvent('domcontentloaded'), button('Open worktree').click()])
  await title('Working tree').click()
  await label('View staged ' + tests).click()
  await button('Mark reviewed').waitFor()
  await shot('10-delivery', 'Staged test in the delivery checkout')
  checkContract(target.path, 'delivery')
  journal(
    'The new worktree matches the downloaded patch. Only the new delivery branch has staged changes.',
  )
  await switchTo(sibling)
  await title('Team').click()
  await label('Team message').waitFor()
  assert.equal(await p.locator('.team-message').count(), 0)
  await title('Friction').click()
  await tab('Resolved').click()
  assert.equal(await p.locator('.friction-report').count(), 0)
  await tab('Open').click()
  assert.equal(await p.locator('.friction-report').count(), 0)
  await shot('11-isolation', 'Clean sibling repository has no conversations or friction reports')
  await app.close()
  await boot()
  await switchTo(work)
  await title('History').click()
  await p.getByText('Clamp checkout discounts', { exact: true }).first().waitFor()
  await p.locator('.status').filter({ hasText: 'Approved' }).first().waitFor()
  assert.match(await p.locator('.session-pulse [data-category="Failed"]').innerText(), /Failed\s*0/)
  await shot('12-restart', 'Approved delivery survived a complete restart')
  await p.getByText('Clamp checkout discounts', { exact: true }).first().click()
  const handoff = p.getByRole('group', { name: 'Team delegation' })
  await handoff.getByRole('button', { name: /Your message/ }).click()
  assert.match(await handoff.getByRole('blockquote').innerText(), /Checkout defect/)
  await shot('12a-delegation', 'Approved session retains the original Team excerpt')
  await button('Source message').click()
  const selected = p.locator('.team-message[data-jump]')
  await selected.waitFor()
  assert.match(await selected.innerText(), /Checkout defect/)
  assert.equal(await selected.evaluate((row) => row === document.activeElement), true)
  await shot('12b-source', 'Returned to the exact message after restart')
  await title('Friction').click()
  await tab('Resolved').click()
  await p
    .locator('.friction-report')
    .getByText('Reported by ' + reporter, { exact: true })
    .first()
    .waitFor()
  await p
    .getByText(/Verified all three discount cases/)
    .first()
    .waitFor()
  await shot('13-resolved', 'Attribution and resolution survived restart')
  await title('Team').click()
  await p.locator('.team-channels button').filter({ hasText: 'friction' }).first().click()
  const resolution = p
    .locator('.team-message')
    .filter({ hasText: 'Verified all three discount cases' })
  await resolution.locator('[data-work=Resolved]').waitFor()
  await shot('14-report-back', 'Team displays the saved resolution after restart')
  assert.equal(git(sibling, 'status', '--porcelain'), '')
  git(sibling, 'apply', dest)
  const replay = execFileSync(process.execPath, ['--test', tests], {
    cwd: sibling,
    encoding: 'utf8',
  })
  file('replay.txt', replay)
  assert.match(replay, /pass [3-9]/)
  assert.match(replay, /fail 0/)
  assert.equal(git(sibling, 'diff', '--full-index'), exported)
  checkContract(sibling, 'replay')
  assert.deepEqual(rendererErrors, [])
  assert.match(readFileSync(join(base, leaf), 'utf8'), /^\/\/ Unsaved local edit/)
  journal(
    'Applied the exported patch to the clean sibling and [retested](replay.txt). Original local edit intact.',
  )
  journal('Workflow complete.')
}
main()
  .catch(async (error) => {
    file('failure.txt', error.stack || error.message)
    journal('FAILED · [' + error.message.split('\n')[0].slice(0, 160) + '](failure.txt)')
    if (p && !p.isClosed()) await shot('failure', 'Failure evidence').catch(() => {})
    process.exitCode = 1
  })
  .finally(async () => {
    try {
      await app?.close()
    } finally {
      require('./workflow-report.cjs')(out)
    }
  })
