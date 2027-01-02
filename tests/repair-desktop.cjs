// Reopen the Chromium fixture's real journals in the packaged desktop app.
// No launches are permitted during this portion of the workflow.
const { openView } = require('./fixtures/openView.ts')
const { _electron, expect } = require('@playwright/test')
const { join, resolve } = require('node:path')
const { pathToFileURL } = require('node:url')
const { execFileSync } = require('node:child_process')
const { readdirSync, existsSync, mkdirSync, symlinkSync } = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const assert = require('node:assert/strict')

function jobs(root) {
  const journals = readdirSync(root)
    .filter((name) => /^qa\.sqlite(?:\.[0-9a-f]{24})?$/.test(name))
    .sort()
  assert.equal(journals.length, 3)
  return journals.map((name) => {
    // A regular read-only handle can create WAL/SHM files in an idle
    // journal. Never change the fixture just to measure the job count.
    const file = join(root, name)
    for (const suffix of ['-wal', '-shm', '-journal'])
      assert.equal(existsSync(file + suffix), false, name + suffix)
    const db = new DatabaseSync(pathToFileURL(file).href + '?immutable=1&mode=ro', {
      readOnly: true,
    })
    try {
      return db.prepare('SELECT id,outcome FROM jobs ORDER BY id').all()
    } finally {
      db.close()
    }
  })
}

module.exports = async function checkDesktop({ temp, project, out, log }) {
  const before = jobs(temp)
  assert.equal(before.filter((jobs) => jobs.length === 0).length, 1)
  // Test the same Git that prepared and reviewed the fixture. Finder's
  // system PATH can otherwise switch to an older Apple Git after restart.
  // Only expose Git, keeping Codex and other user tools out of the test.
  const bin = join(temp, 'tools')
  mkdirSync(bin)
  const git = execFileSync('/usr/bin/which', ['git'], { encoding: 'utf8' }).trim()
  symlinkSync(git, join(bin, 'git'))
  const PATH = bin + ':/usr/bin:/bin:/usr/sbin:/sbin'
  log(
    execFileSync('git', ['--attr-source=HEAD', '--version'], {
      cwd: project,
      env: { PATH },
      encoding: 'utf8',
    }).trim(),
  )
  const app = await _electron.launch({
    executablePath: resolve('release/mac-arm64/Factory.app/Contents/MacOS/Factory'),
    cwd: project,
    args: ['--user-data-dir=' + join(temp, 'profile'), '--noerrdialogs'],
    env: {
      PATH,
      HOME: temp,
      TMPDIR: temp + '/',
      CODEX_HOME: join(temp, 'codex'),
      FACTORY_WORKSPACE: project,
      FACTORY_WORKTREES: join(temp, 'worktrees'),
      FACTORY_DB: join(temp, 'qa.sqlite'),
    },
    timeout: 30000,
  })
  let page
  try {
    page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    const dismiss = page
      .locator('.team-toast')
      .getByRole('button', { name: 'Dismiss notification', exact: true })
    await page.addLocatorHandler(dismiss, () => dismiss.click())
    const button = (name) => page.getByRole('button', { name, exact: true })
    const status = page.getByRole('region', { name: 'Isolated fixes' })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await button('Team inbox').click()
    await button('Project fixes from inbox').click()
    const inbox = page.getByRole('dialog', { name: 'Project fixes' })
    await expect(inbox).toContainText('Approved locally')
    const saved = await inbox.getByText(/^Snapshot /).getAttribute('title')
    assert.match(saved, /^[0-9a-f]{64}$/)
    await page.screenshot({ path: join(out, '21-desktop-inbox.png') })
    log('[Cold desktop launch found the saved approval from the inbox](21-desktop-inbox.png)')
    await inbox.getByRole('button', { name: 'View deliveries' }).click()
    const deliveries = page.getByRole('dialog', { name: 'Approved deliveries' })
    await button('Check status for delivery/discount').click()
    await expect(deliveries).toContainText('Matches approved index')
    await page.screenshot({ path: join(out, '21-desktop-team.png') })
    log(
      '[Verified the staged index from Project fixes before activating the repair](21-desktop-team.png)',
    )
    await deliveries.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(deliveries).toBeHidden()
    await inbox.getByRole('button', { name: 'View thread' }).click()
    await expect(status).toContainText(saved.slice(0, 10))
    await openView(page, 'Working tree')
    await button('Compare branch').click()
    await page.getByRole('checkbox', { name: 'Select discount.mjs' }).click()
    await button('Open Team thread').click()
    await button('Fix status for fix/discount').click()
    await expect(status).toContainText('Approved locally', { timeout: 12000 })
    const revision = await status.locator('.fix-progress code').getAttribute('title')
    assert.equal(revision, saved)
    await button('Open fix').click()
    await button('View delivery record').click()
    await expect(page.getByText(/Approved snapshot/)).toContainText(revision.slice(0, 10))
    await button('Preview approved selection').click()
    await expect(page.getByText(/Checkout changed since approval/)).toBeVisible()
    await expect(button('Deliver fix')).toHaveCount(0)
    await page.screenshot({ path: join(out, '21-desktop-fix.png') })
    log('[Desktop reopened the matching approval and detected the later edit](21-desktop-fix.png)')
    await button('Delivery history').click()
    const history = page.getByRole('dialog', { name: 'Delivery history' })
    await expect(history).toContainText('Staged at delivery')
    await button('Check status for delivery/discount').click()
    await expect(history).toContainText('Matches approved index')
    await page.screenshot({ path: join(out, '21-desktop-history.png') })
    log(
      '[After restart the staged delivery still matches although the repair has changed](21-desktop-history.png)',
    )
    await history.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByTitle('Close session', { exact: true }).click()
    await button('Open source thread').click()
    await expect(status).toContainText(revision.slice(0, 10), { timeout: 12000 })
    await expect(status).toContainText('Approved locally')
    await status.scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(out, '22-desktop-source.png') })
    log('[Desktop returned to the source Team thread and original receipt](22-desktop-source.png)')
    assert.deepEqual(errors, [])
  } catch (error) {
    const comparison = await page
      ?.locator('.branch-review')
      .first()
      .textContent({ timeout: 1000 })
      .catch(() => null)
    if (comparison) log('Branch review at failure · ' + comparison.slice(0, 500))
    await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    throw error
  } finally {
    await app.close()
  }
  assert.deepEqual(jobs(temp), before)
  log(
    'All three journals retained the original job IDs and outcomes across the desktop round trip.',
  )
}
