const { openView } = require('./fixtures/openView.ts')
// Extension of the branch review workflow. Runs in the same disposable Git repository.
const { DatabaseSync } = require('node:sqlite')
const { expect } = require('@playwright/test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
module.exports = async function fix({
  reviewer,
  builder,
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
}) {
  const newFiles = process.argv.includes('--new-files')
  const expectedStatus = ' M discount.mjs\n' + (newFiles ? '?? discount.md\n' : '')
  const title = 'Keep discounted totals nonnegative'
  const label = (name) => page.getByLabel(name, { exact: true })
  await button('Prepare isolated fix').click()
  await label('New branch').fill('fix/discount')
  await label('Goal title').fill(title)
  await label('Instructions').fill(
    `Restore the zero floor in discount.mjs. Lead inspect and hand off a brief plan. Builder change ${newFiles ? '' : 'only '}discount.mjs to restore the original behavior from the reviewed ancestor, preserving formatting and public API. ${newFiles ? 'Also create a new untracked discount.md with a one-sentence explanation of the zero floor. Do not stage any files. ' : ''}Run node --test discount.test.mjs. Tester and Reviewer independently run the same test and inspect git diff. Do not commit, delegate, or use the network.`,
  )
  await label('Acceptance checks').fill(
    'All three tests pass with node --test discount.test.mjs.\n' +
      (newFiles
        ? 'Only discount.mjs and the new discount.md change.'
        : 'Only discount.mjs changes.'),
  )
  const selectedReply = page.getByRole('checkbox', { name: 'Include reply from ' + reviewer + ',' })
  await expect(selectedReply).not.toBeChecked()
  await selectedReply.click()
  await expect(selectedReply).toBeChecked()
  await page.locator('.repair-quote').last().scrollIntoViewIfNeeded()
  await audit()
  await shot('08-brief', 'One selected reviewer reply and two acceptance checks')
  await page.setViewportSize({ width: 320, height: 740 })
  await audit()
  await shot('09-compact', 'Brief on a 320 px screen')
  await page.setViewportSize({ width: 1280, height: 810 })
  if (!signed) {
    const db = new DatabaseSync(process.env.FACTORY_DB)
    try {
      db.exec(
        "CREATE TRIGGER fail_once BEFORE UPDATE ON repair_receipts WHEN NEW.phase='ready' BEGIN SELECT RAISE(ABORT,'interrupted'); END",
      )
      await button('Create worktree').click()
      await expect(button('Retry same brief')).toBeVisible()
      await button('Cancel').click()
      db.exec('DROP TRIGGER fail_once')
      await page.reload()
      await openView(page, 'Working tree')
      await button('Compare branch').click()
      await page.getByRole('checkbox', { name: 'Select discount.mjs' }).click()
      await button('Open Team thread').click()
      await button('Recover draft').click()
      await expect(label('Goal title')).toHaveValue(title)
      await expect(label('Goal title')).toBeDisabled()
      await audit()
      await shot(
        '09-recovery',
        'Original brief recovered after interrupted acknowledgement and reload',
      )
    } finally {
      db.close()
    }
  }
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/repairs') && r.request().postDataJSON().action === 'prepare',
  )
  await button(signed ? 'Create worktree' : 'Finish saving').click()
  const response = await saved
  const receipt = await response.json()
  assert.equal(receipt.phase, 'ready', receipt.error)
  await expect(page.getByText(/Draft saved\. Choose a team/)).toBeVisible()
  await audit()
  await shot('10-confirm', 'Isolated checkout saved before dispatch')
  await button('Stay here').click()
  const disclosure = button('Fix status for fix/discount')
  const statusRow = page.getByRole('region', { name: 'Isolated fixes' })
  const statusRead = () =>
    page
      .waitForResponse(
        (r) => r.url().endsWith('/api/repairs') && r.request().postDataJSON().action === 'progress',
      )
      .then((r) => r.json())
  const pending = statusRead()
  await disclosure.click()
  assert.deepEqual(await pending, { phase: 'draft', checks: 2 })
  await expect(statusRow).toContainText('Draft saved')
  await shot('10-team-draft', 'Source thread shows a saved draft with no agent jobs')
  const fixes = page.getByRole('dialog', { name: 'Project fixes' })
  await button('Back to channel').click()
  await button('Project fixes').click()
  await expect(fixes).toContainText('Draft saved')
  await fixes.getByRole('searchbox').fill('discount')
  await audit()
  await shot('10-fixes', 'Find a draft by branch from outside its discussion')
  await fixes.getByRole('button', { name: 'View thread' }).click()
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
  await expect(statusRow).toContainText('Draft saved')
  async function navigate(name, scope, field) {
    if (signed) return button(name).click()
    let interrupted = false
    const failRead = async (route) => {
      const req = route.request()
      if (
        !interrupted &&
        req.headers()['x-factory-workspace'] === scope &&
        !req.postDataJSON().key
      ) {
        interrupted = true
        return route.fulfill({ status: 503, json: { error: 'Temporary journal failure' } })
      }
      return route.continue()
    }
    await page.route('**/api/state', failRead)
    await button(name).click()
    await expect(button('Retry connection')).toBeVisible()
    assert.ok(new URL(page.url()).hash.includes(field + '='))
    await page.unroute('**/api/state', failRead)
    await button('Retry connection').click()
    log('Injected journal outage during ' + name + '. Retry kept the exact destination.')
  }
  await navigate('Open fix', receipt.target, 'repair')
  await expect(label('Goal title')).toHaveValue(title, { timeout: 20000 })
  assert.ok(!page.url().includes('repair='))
  assert.ok(!(await label('Desired result').inputValue()).includes(head))
  const context = page.getByRole('button', { name: /fix\/discount.*1 reply/ })
  await context.click()
  await expect(label('Repair context')).toContainText(head)
  await expect(label('Repair context')).toContainText(reviewer)
  await expect(label('Repair context')).not.toContainText('Builder ready')
  await shot('11-context', 'Quoted findings remain separate from the editable goal')
  await context.click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('combobox', { name: 'Team pipeline' }).click()
  await page.getByRole('option', { name: 'Standard delivery' }).click()
  const edit = page.getByRole('switch', { name: /Allow Builder to edit/ })
  await expect(edit).not.toBeChecked()
  await edit.click()
  await expect(page.getByRole('switch', { name: 'Review Builder handoffs' })).toBeChecked()
  await audit()
  await shot('11-permissions', 'Target draft with Builder review enabled')
  const api = async (name, body) =>
    page.evaluate(
      async ({ name, body }) => {
        const hash = new URLSearchParams(location.hash.slice(1))
        const r = await fetch('/api/' + name, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Factory': '1',
            'X-Factory-Root': hash.get('root'),
            'X-Factory-Workspace': hash.get('workspace') || 'root',
          },
          body: JSON.stringify(body),
        })
        if (!r.ok) throw Error(await r.text())
        return r.json()
      },
      { name, body },
    )
  const list = async () => api('goals', { action: 'list' })
  const [draft] = await api('goal-drafts', { action: 'list' })
  assert.equal(draft.id, receipt.id)
  assert.deepEqual(
    draft.input.repair.replies.map((r) => r.author),
    [reviewer],
  )
  assert.ok(!draft.input.repair.replies.some((reply) => reply.author === builder))
  assert.deepEqual(await list(), [])
  const choices = await api('projects', { action: 'list' })
  assert.equal(choices.selected, receipt.target)
  const cwd = choices.choices.find((c) => c.id === receipt.target).path
  assert.equal(readFileSync(join(cwd, 'discount.mjs'), 'utf8'), regression)
  log(
    'Opened the exact target draft. No target goal launched. The source-only edit did not follow it.',
  )
  if (!signed && !newFiles) {
    await button('Save draft').click()
    await expect(label('Goal title')).toHaveCount(0)
    return
  }
  await button('Start goal').click()
  await expect(button('Approve & run')).toBeEnabled({ timeout: 150000 })
  const [held] = await list()
  assert.equal(held.requestId, receipt.id)
  assert.equal(held.steps.length, 1)
  await expect(label('Builder checkout')).toContainText('fix/discount')
  await shot('12-held', 'Lead finished. Builder paused for approval in fix/discount')
  await navigate('Open source thread', 'root', 'discussion')
  await expect(statusRow).toContainText('Builder approval needed', { timeout: 20000 })
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
  await expect(button('View comparison')).toBeVisible()
  await statusRow.scrollIntoViewIfNeeded()
  await shot('12-team-held', 'The original discussion shows who needs approval')
  assert.equal((await api('projects', { action: 'list' })).selected, 'root')
  await openView(page, 'Working tree')
  await button('Team inbox').click()
  await button('Project fixes from inbox').click()
  await expect(fixes).toContainText('Builder approval needed')
  await fixes.getByRole('radio', { name: 'Needs you', exact: true }).click()
  await expect(fixes).toContainText(title)
  await audit()
  await shot('12-inbox', 'Locate the pending Builder from the workspace inbox')
  await fixes.getByRole('button', { name: 'Open fix' }).click()
  await expect(button('Approve & run')).toBeEnabled({ timeout: 20000 })
  assert.equal((await list())[0].proposal.id, held.proposal.id)
  await button('Approve & run').click()
  await expect
    .poll(async () => (await list())[0].steps.length, { timeout: 30000 })
    .toBeGreaterThan(1)
  if (!signed) {
    await expect.poll(async () => (await list())[0].proposal?.id, { timeout: 20000 }).toBeTruthy()
    assert.notEqual((await list())[0].proposal.id, held.proposal.id)
    await button('Approve & run').click()
    await expect.poll(async () => (await list())[0].status, { timeout: 20000 }).toBe('review')
  }
  await expect
    .poll(async () => (await list())[0].status, { timeout: 300000, intervals: [1500] })
    .not.toBe('running')
  const [goal] = await list()
  log('Delivery reached ' + goal.status + ' with ' + goal.steps.length + ' turns. ' + goal.note)
  await shot('13-delivery', 'Delivery state after independent testing and review')
  assert.equal(goal.status, 'review')
  if (signed) assert.equal(goal.steps.length, 4)
  else {
    assert.equal(goal.decisions.length, 2)
    writeFileSync(join(cwd, 'discount.mjs'), original)
    writeFileSync(join(cwd, 'discount.md'), 'Discounts are clamped at zero.\n')
    log(
      'Fixture only. Simulated an editor saving the fix and a new Markdown file after two Builder approvals.',
    )
  }
  if (newFiles) assert.ok(readFileSync(join(cwd, 'discount.md'), 'utf8').trim())
  assert.equal(goal.steps[1].prompt, held.proposal.prompt)
  assert.equal(goal.decisions[0].job, goal.steps[1].job)
  assert.equal(readFileSync(join(cwd, 'discount.mjs'), 'utf8'), original)
  assert.equal(
    readFileSync(join(cwd, 'discount.test.mjs'), 'utf8'),
    git('show', head + ':discount.test.mjs') + '\n',
  )
  const exec = (cmd, ...args) =>
    execFileSync(cmd, args, {
      cwd,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    })
  assert.equal(exec('git', 'rev-parse', 'HEAD').trim(), head)
  assert.equal(exec('git', 'status', '--porcelain'), expectedStatus)
  const checks = exec(process.execPath, '--test', 'discount.test.mjs')
  assert.match(checks, /pass 3/)
  writeFileSync(join(out, 'checks.txt'), checks)
  writeFileSync(join(out, 'delivery.patch'), exec('git', 'diff'))
  log(
    'Three independent checks passed. Verified Git status in the repair checkout: ' +
      JSON.stringify(expectedStatus),
  )
  const preview = () =>
    page.waitForResponse((r) => r.url().endsWith('/api/repair-changes')).then((r) => r.json())
  const initial = preview()
  const expand = async () => {
    const control = page.getByRole('button', { name: /Review checkout files/ })
    if ((await control.getAttribute('aria-expanded')) !== 'true') await control.click()
  }
  const review = page.getByRole('tab', { name: 'Review', exact: true })
  const changes = page.getByRole('tab', { name: /Changes/ })
  const approve = button('Approve delivery')
  const ack = page.getByRole('checkbox', { name: 'Acknowledge excluded files' })
  const refresh = async () => {
    const response = preview()
    await button('Refresh repair changes').click()
    const data = await response
    await expect(button('Refresh repair changes')).toBeEnabled()
    return data
  }
  await button('Review delivery').click()
  await expect(page.getByRole('tab', { name: 'Review', exact: true })).toBeVisible()
  await expect(page.getByText(/Current checkout · 1 tracked file/)).toBeVisible({ timeout: 18000 })
  await shot('14-review', 'Inspect local delivery with the original source still untouched')
  const inventory = await initial
  assert.deepEqual(inventory.additions, [])
  if (newFiles) {
    assert.deepEqual(
      inventory.untracked.map((f) => f.path),
      ['discount.md'],
    )
    await expand()
    await expect(ack).not.toBeChecked()
    await page.setViewportSize({ width: 320, height: 740 })
    await audit()
    await shot('14-compact', 'Review scope and exclusions on a 320 px display')
    await page.setViewportSize({ width: 1280, height: 810 })
    await button('Include discount.md').click()
    await expect(button('Inspect discount.md')).toBeEnabled()
    await shot('14-selected', 'New file selected for this approval')
    await button('Inspect discount.md').click()
    await expect(page.getByText(/Current checkout · new file included for review/)).toBeVisible()
    await expect(page.locator('diffs-container').last()).toBeVisible()
    await shot('14-new', 'Explicitly requested new file diff')
    await expect(changes).toContainText('2')
    await button('Mark reviewed').click()
    await button('Comment').click()
    await label('Review comment').fill(
      'Does the zero floor apply when the rebate equals the price?',
    )
    await button('Save comment').click()
    await button('Reply').click()
    await label('Thread reply').fill('The equal-price regression test passes.')
    await button('Post reply').click()
    await expect(page.locator('.thread-reply')).toContainText('equal-price')
    await shot('14-thread', 'Thread attached to the exact new file revision')
    await button('Resolve').click()
    await expect(button('Reopen')).toBeVisible()
  }
  await expand()
  await button('Inspect discount.mjs').click()
  await expect(page.getByText(/Current checkout · tracked changes since/)).toBeVisible()
  await expect(page.locator('diffs-container').last()).toBeVisible()
  await shot('15-patch', 'Current Git patch available even for shell edits')
  let reviewed = await refresh()
  await review.click()
  await page.getByRole('button', { name: /Use results/ }).click()
  await button('I verified all 2 checks').click()
  await expect(approve).toBeEnabled()
  if (newFiles) {
    await expand()
    await button('Remove discount.md').click()
    await expect(ack).toBeEnabled()
    await expect(approve).toBeDisabled()
    await ack.click()
    await expect(approve).toBeEnabled()
    await refresh()
    await expect(ack).not.toBeChecked()
    await expect(approve).toBeDisabled()
    await button('Include discount.md').click()
    await expect(approve).toBeEnabled()
    if (!signed) {
      writeFileSync(join(cwd, 'discount.md'), 'Discounts are capped at zero.\n')
      await approve.click()
      await expect(page.getByText(/The repair changed/).first()).toBeVisible()
      await expect(approve).toBeDisabled()
      await shot('15-stale', 'Concurrent change rejected before approval')
      const state = await api('state', {})
      assert.notEqual(
        state.tasks.find((t) => t.job === goal.steps.at(-1).job)?.decision,
        'Approved',
      )
      reviewed = await refresh()
      await refresh()
      await expect(approve).toBeDisabled()
      await button('I reviewed this revision').click()
      await expect(approve).toBeEnabled()
      log('Concurrent edit rejected. Two refreshes kept the confirmation gate closed.')
    }
  }
  await approve.click()
  await expect(button('View delivery record')).toBeVisible()
  await page.evaluate(() => window.__factoryFlushWrites())
  await shot('16-record', 'Local approval recorded after tests and diff review')
  const state = await api('state', {})
  const record = state.tasks.find((t) => t.job === goal.steps.at(-1).job)
  assert.equal(record.decision, 'Approved')
  if (newFiles) {
    assert.equal(record.comments[0].path, 'discount.md')
    assert.equal(record.comments[0].resolved, true)
    assert.equal(record.comments[0].replies.length, 1)
    assert.ok(record.reviewedPatches.includes(record.comments[0].patchId))
  }
  assert.deepEqual(record.repairProof, {
    revision: reviewed.revision,
    selected: reviewed.additions.map((p) => p.id),
    acknowledged: false,
  })
  const reopened = preview()
  await button('View delivery record').click()
  await expect(page.getByText(/Approved snapshot/)).toBeVisible()
  await expect(ack).toHaveCount(0)
  assert.deepEqual((await reopened).additions, [])
  if (newFiles) {
    await button('Preview approved selection').press('Enter')
    await expect(page.getByRole('button', { name: /Review checkout files/ })).toBeFocused()
  }
  await expect(page.getByText('Preview matches the approved revision.')).toBeVisible()
  await shot('17-receipt', 'Live checkout compared against the original approval')
  if (newFiles)
    await require('./deliver-fix.cjs')({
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
    })
  if (newFiles && !signed) {
    await button('Deliver fix').click()
    writeFileSync(join(cwd, 'discount.md'), 'Changed after approval.\n')
    await button('Verify and download').click()
    await expect(page.getByText('Patch download failed')).toBeVisible()
    await audit()
    await shot('17-rejected', 'A file changed while the delivery dialog was open')
    await button('Cancel').click()
    await refresh()
    await expect(page.getByText(/Checkout changed since approval/)).toBeVisible()
    await expect(button('Deliver fix')).toHaveCount(0)
    await shot('18-drift', 'Later edits leave the saved approval intact')
    const savedRecord = (await api('state', {})).tasks.find((t) => t.job === record.job)
    assert.deepEqual(savedRecord.repairProof, record.repairProof)
    assert.equal(savedRecord.decision, 'Approved')
  }
  assert.equal(
    record.entries.some((e) => e.origin?.startsWith('Current checkout')),
    false,
  )
  assert.equal(exec('git', 'status', '--porcelain'), expectedStatus)
  log('Approved locally. The live patch stayed out of the transcript and no commit was created.')
  await page.getByTitle('Close session', { exact: true }).click()
  await button('Open source thread').click()
  await expect(statusRow).toContainText('Approved locally', { timeout: 20000 })
  await expect(statusRow).toContainText(record.repairProof.revision.slice(0, 10))
  await expect(statusRow).toContainText('2/2 checks verified')
  await statusRow.scrollIntoViewIfNeeded()
  await audit()
  await shot('19-team', 'Saved approval and checks in the original Team thread')
  const deliveries = page.getByRole('dialog', { name: 'Approved deliveries' })
  const dismissDeliveries = async () => {
    await deliveries.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(deliveries).toBeHidden()
  }
  if (newFiles) {
    await button('View deliveries').click()
    await button('Check status for delivery/discount').click()
    await expect(deliveries).toContainText('Matches approved index')
    await audit()
    await shot(
      '19-verified',
      'Check the staged worktree directly from the original Team discussion',
    )
    if (!signed) {
      // Treat a mismatched response as stale even when Git reported a match.
      await page.route(
        '**/api/team-deliveries',
        async (route) => {
          const response = await route.fetch()
          const body = await response.json()
          body.pin.root = 'other'
          await route.fulfill({ response, json: body })
        },
        { times: 1 },
      )
      await button('Open delivery/discount').click()
      await expect(deliveries).toContainText('Refresh the fix')
      await expect(deliveries).not.toContainText('delivery/discount')
      await audit()
      await shot('19-stale', 'Mismatched source receipt clears old rows and blocks navigation')
      await button('Retry').click()
      await expect(deliveries).toContainText('Status not checked')
    }
    await dismissDeliveries()
  }
  await page.setViewportSize({ width: 320, height: 740 })
  await statusRow.scrollIntoViewIfNeeded()
  await audit()
  await shot('20-team-narrow', 'Approval record on a 320 px screen')
  await button('Project fixes').click()
  await expect(fixes).toContainText('Approved locally')
  await fixes.getByRole('radio', { name: 'History', exact: true }).click()
  await fixes.getByRole('searchbox').fill(record.repairProof.revision.slice(0, 8))
  await expect(fixes).toContainText(record.repairProof.revision.slice(0, 10))
  await audit()
  await shot('20-inbox', 'Search by approval revision at 320 px')
  if (newFiles) {
    await fixes.getByRole('button', { name: 'View deliveries' }).click()
    await button('Check status for delivery/discount').click()
    await expect(deliveries).toContainText('Matches approved index')
    await audit()
    await shot('20-worktrees', 'Project fixes opens a verified worktree list at 320 px')
    await dismissDeliveries()
    await expect(fixes.getByRole('searchbox')).toHaveValue(record.repairProof.revision.slice(0, 8))
  }
  await fixes.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(fixes).toHaveCount(0)
  assert.ok(!page.url().includes('discussion='))
  const refreshed = statusRead()
  await button('Refresh fix status').click()
  const progress = await refreshed
  assert.equal(progress.phase, 'approved')
  assert.equal(progress.revision, record.repairProof.revision)
  assert.equal(progress.included, newFiles ? 1 : 0)
  if (newFiles)
    assert.deepEqual(progress.deliveries, { staged: signed ? 1 : 2, attention: 0, more: false })
  assert.ok(!JSON.stringify(progress).includes('discount'))
  if (!signed) {
    const composer = label('Team message')
    await composer.fill(
      [
        'Keyboard check for `price`',
        '```js',
        'assert.equal(price(500, 700), 0, "An oversized rebate should never create a negative price")',
        '```',
      ].join('\n'),
    )
    // Enter requests an agent response. This keyboard fixture only posts a code sample.
    await page.getByRole('button', { name: /^Post( only)?$/ }).click()
    const code = page.getByRole('region', { name: 'Code block' }).last()
    await expect(code).toContainText('An oversized rebate')
    await code.focus()
    await expect(code).toBeFocused()
    await code.press('ArrowRight')
    await expect.poll(() => code.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    await audit()
    await shot('20-wide-code', 'Keyboard scrolling of a long regression test at 320 px')
    await page.evaluate(() => window.__factoryFlushWrites())
  }
  const sourceState = await api('state', {})
  assert.ok(!sourceState.tasks.some((t) => t.job === record.job))
  assert.ok(!sourceState.team.some((p) => p.body.includes('equal-price regression test passes')))
  log(
    'Returned to the original Team thread with aggregate approval status only. The child review and tasks stayed in their checkout.',
  )
  if (newFiles) {
    await page.setViewportSize({ width: 1280, height: 810 })
    await button('View deliveries').click()
    await button('Open delivery/discount').click()
    await expect(
      page.locator('.working-tree').getByRole('heading', { name: 'Working tree', exact: true }),
    ).toBeVisible({
      timeout: 15000,
    })
    await expect(button('View staged discount.md')).toBeVisible()
    await button('View staged discount.mjs').click()
    await expect(page.locator('diffs-container')).toContainText('Math.max')
    await audit()
    await shot(
      '20-open',
      'Team opens the freshly checked staged diff without another repair launch',
    )
  }
}
