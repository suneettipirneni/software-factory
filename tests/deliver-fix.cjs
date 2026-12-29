const { expect } = require('@playwright/test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { readFileSync, writeFileSync, mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

module.exports = async function deliver({
  page,
  button,
  audit,
  shot,
  log,
  head,
  out,
  receipt,
  reviewed,
  cwd,
}) {
  const dialog = page.getByRole('dialog', { name: 'Deliver fix' })
  const open = async () => {
    await button('Deliver fix').click()
    await expect(dialog).toBeVisible()
  }
  const close = async () => {
    await button('Done').click()
    await expect(dialog).toBeHidden()
  }
  const history = page.getByRole('dialog', { name: 'Delivery history' })
  const showHistory = async () => {
    await button('Delivery history').click()
    await expect(history).toBeVisible()
  }
  const dismissHistory = async () => {
    await history.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(history).toBeHidden()
  }
  await showHistory()
  await expect(history).toContainText('No worktree deliveries yet')
  await dismissHistory()
  await open()
  await audit()
  await shot('17-deliver', 'Verify the exact tracked and new files before delivery')
  await page.setViewportSize({ width: 320, height: 740 })
  await audit()
  await shot('17-deliver-320', 'Approved delivery at 320 px')
  await page.setViewportSize({ width: 1280, height: 810 })
  const [download, reply] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page
      .waitForResponse((r) => r.url().endsWith('/api/repair-delivery'))
      .then(async (r) => {
        assert.ok(r.ok(), await r.text())
        return r
      }),
    button('Verify and download').click(),
    expect(dialog).toContainText('Patch verified', { timeout: 10000 }),
  ])
  assert.equal(reply.status(), 200)
  const file = join(out, 'approved.patch')
  await download.saveAs(file)
  assert.equal(
    readFileSync(file, 'utf8'),
    [...reviewed.files, ...reviewed.additions].map((p) => p.patch).join(''),
  )
  log('[Approved patch](approved.patch) matches the reviewed files in order.')
  await expect(dialog).toContainText('Patch verified')
  await close()

  const call = (dir, cmd, ...args) =>
    execFileSync(cmd, args, {
      cwd: dir,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    })
  function check(dir, name) {
    assert.equal(call(dir, 'git', 'rev-parse', 'HEAD').trim(), head)
    assert.equal(call(dir, 'git', 'status', '--porcelain'), 'A  discount.md\nM  discount.mjs\n')
    for (const path of ['discount.md', 'discount.mjs']) {
      const original = readFileSync(join(cwd, path), 'utf8')
      assert.equal(call(dir, 'git', 'show', ':' + path), original)
      assert.equal(readFileSync(join(dir, path), 'utf8'), original)
    }
    const checks = call(dir, process.execPath, '--test', 'discount.test.mjs')
    assert.match(checks, /pass 3/)
    writeFileSync(join(out, name + '-checks.txt'), checks)
    log(
      name +
        ' · Both staged files match the reviewed bytes on ' +
        head +
        '. [Independent tests](' +
        name +
        '-checks.txt)',
    )
  }
  const scratch = mkdtempSync(join(tmpdir(), 'factory-delivery-'))
  try {
    call(scratch, 'git', 'clone', '--quiet', '--no-local', '--no-checkout', cwd, '.')
    call(scratch, 'git', 'checkout', '--quiet', '--detach', head)
    call(scratch, 'git', 'apply', '--index', file)
    check(scratch, 'download')
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  await open()
  await dialog.getByRole('tab', { name: 'New worktree' }).click()
  const branch = dialog.getByLabel('New branch')
  await page.setViewportSize({ width: 320, height: 740 })
  await branch.fill('delivery/../broken')
  await expect(button('Create and stage')).toBeDisabled()
  await expect(branch).toHaveAttribute('aria-invalid', 'true')
  await audit()
  await shot('17-invalid', 'Invalid branch input blocked before any request')
  await branch.fill('delivery/discount')
  await page.setViewportSize({ width: 1280, height: 810 })
  await audit()
  await shot('17-branch', 'Separate destination prepared for local staging')
  const pending = page.waitForResponse((r) => r.url().endsWith('/api/repair-delivery'))
  await button('Create and stage').click()
  const response = await pending
  assert.ok(response.ok(), await response.text())
  const result = await response.json()
  assert.equal(result.result.phase, 'staged')
  const dir = result.checkout.path
  assert.notEqual(dir, cwd)
  assert.equal(call(dir, 'git', 'branch', '--show-current').trim(), 'delivery/discount')
  check(dir, 'staged')
  await expect(dialog).toContainText('Staged on delivery/discount')
  await audit()
  await shot('17-staged', 'Verified staging, no commit or push')
  await close()
  if (!process.argv.includes('--signed-in')) {
    // Drop the acknowledgement only after the service returned success.
    // The operator must be able to find the result without another write.
    await open()
    await dialog.getByRole('tab', { name: 'New worktree' }).click()
    await branch.fill('delivery/lost-reply')
    let responses = 0
    const lose = async (route) => {
      const saved = await route.fetch()
      assert.equal(saved.status(), 200)
      const payload = await saved.json()
      assert.equal(payload.result.phase, 'staged')
      responses++
      await route.abort('failed')
    }
    await page.route('**/api/repair-delivery', lose)
    await button('Create and stage').click()
    await expect(dialog).toContainText('Worktree delivery failed', { timeout: 12000 })
    await page.unroute('**/api/repair-delivery', lose)
    assert.equal(responses, 1)
    await button('Cancel').click()
    await expect(dialog).toBeHidden()
  }
  await showHistory()
  await expect(history).toContainText('Staged at delivery')
  if (!process.argv.includes('--signed-in')) {
    await expect(history.getByRole('listitem')).toHaveCount(2)
    await button('Check status for delivery/lost-reply').click()
    await expect(history.getByRole('article', { name: 'delivery/lost-reply' })).toContainText(
      'Matches approved index',
    )
    await shot(
      '17-recovered',
      'Saved delivery found after a lost response without repeating Git writes',
    )
  }
  const inspect = button('Check status for delivery/discount')
  const reopen = button('Open delivery/discount')
  await inspect.click()
  await expect(history.getByRole('article', { name: 'delivery/discount' })).toContainText(
    'Matches approved index',
  )
  await audit()
  await shot('17-history', 'Saved worktree and independently verified index')
  await page.setViewportSize({ width: 320, height: 740 })
  await audit()
  await shot('17-history-320', 'Delivery history at 320 px')
  await page.setViewportSize({ width: 1280, height: 810 })
  if (process.argv.includes('--signed-in')) return dismissHistory()

  // Hold the validated response as if it were in flight. Dismissing and
  // reopening history must not activate the earlier target runtime.
  const checked = Promise.withResolvers()
  const release = Promise.withResolvers()
  const finished = Promise.withResolvers()
  let activations = 0
  const countOpen = (r) => {
    if (r.url().endsWith('/api/info') && r.headers()['x-factory-workspace'] === result.checkout.id)
      activations++
  }
  page.on('request', countOpen)
  await page.route(
    '**/api/delivery-history',
    async (route) => {
      try {
        const response = await route.fetch()
        assert.ok(response.ok())
        checked.resolve()
        await release.promise
        await route.fulfill({ response }).catch(() => {})
      } catch (error) {
        checked.reject(error)
      } finally {
        finished.resolve()
      }
    },
    { times: 1 },
  )
  await reopen.click()
  await checked.promise
  await dismissHistory()
  release.resolve()
  await finished.promise
  await showHistory()
  await expect(history).toContainText('Status not checked')
  await expect(history).not.toContainText('Matches approved index')
  assert.equal(activations, 0)
  page.off('request', countOpen)
  log(
    'Canceled Open before the response arrived. No activation occurred. Reopened history cleared previous checks.',
  )

  const returnURL = new URL(page.url())
  returnURL.hash += '&repair=' + receipt.id
  call(cwd, 'git', 'worktree', 'lock', dir)
  await reopen.click()
  await expect(history).toContainText('Unavailable')
  await expect(reopen).toBeDisabled()
  await page.route(
    '**/api/delivery-history',
    (route) => route.fulfill({ status: 503, json: { error: 'History offline' } }),
    { times: 1 },
  )
  await inspect.click()
  await expect(history).toContainText('History offline')
  await expect(reopen).toBeDisabled()
  await expect(button('Create and stage')).toHaveCount(0)
  await audit()
  await shot('17-locked', 'The new checkout was locked. Retry opens it without staging again.')
  call(cwd, 'git', 'worktree', 'unlock', dir)
  const path = join(dir, 'discount.md')
  const originalText = readFileSync(path)
  writeFileSync(path, 'Edited after staging.\n')
  await inspect.click()
  await expect(history).toContainText('Changes detected')
  await shot('17-changed', 'Working copy drift kept separate from the original staging result')
  writeFileSync(path, originalText)
  await button('Refresh delivery history').click()
  await expect(history).toContainText('Status not checked')
  await inspect.click()
  await expect(history.getByRole('article', { name: 'delivery/discount' })).toContainText(
    'Matches approved index',
  )
  await reopen.click()
  await page.waitForURL(
    (url) => new URLSearchParams(url.hash.slice(1)).get('workspace') === result.checkout.id,
  )
  await expect(
    page.locator('.working-tree').getByRole('heading', { name: 'Working tree', exact: true }),
  ).toBeVisible()
  assert.ok(!page.url().includes('tree='))
  await expect(button('View staged discount.md')).toBeVisible()
  await button('View staged discount.mjs').click()
  await expect(page.locator('diffs-container')).toContainText('Math.max')
  await shot('17-open', 'A separate checkout shows exactly two staged files')
  await page.goto('about:blank')
  await page.goto(returnURL.href)
  await button('View delivery record').click()
  await button('Preview approved selection').click()
  await expect(page.getByText('Preview matches the approved revision.')).toBeVisible()
}
