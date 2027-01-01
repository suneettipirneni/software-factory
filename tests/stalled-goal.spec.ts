import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
test('two identical failed checks pause a live goal until a deliberate guided resume', async ({
  page,
}) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const open = () => page.getByTitle('Goals', { exact: true }).click()
  await page.goto('/')
  await open()
  await click('New goal')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Stall checkout verification')
  await page
    .getByLabel('Desired result')
    .fill('Stall checkout verification until the repeated failure is investigated')
  await page.getByLabel('Success criteria').fill('Discounts cannot make the total negative')
  await page.getByRole('combobox', { name: 'Maximum cycles' }).click()
  await page.getByRole('option', { name: '3', exact: true }).click()
  await click('Start goal')
  const failure = page.getByLabel('Repeated check failure')
  await expect(failure).toContainText('-10 !== 0', { timeout: 20000 })
  await page.reload()
  await open()
  await expect(failure).toContainText('pnpm test')
  await expect(page.getByLabel('Acceptance evidence')).toContainText('Passing rerun required')
  await expect
    .poll(() => failure.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeLessThanOrEqual(1)
  await page.getByLabel('Additional guidance').fill('Verify clamping before retrying.')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/stalled.png' })
  await click('Resume with cycle 3')
  await expect(page.getByRole('button', { name: 'Review delivery' })).toBeVisible({
    timeout: 16000,
  })
  await expect(failure).toHaveCount(0)
})

test('a failed criterion overrules PASS and returns to Builder for a fresh review', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Goals', { exact: true }).click()
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('New goal')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Enforce criterion retries')
  await page.getByLabel('Desired result').fill('Implement cart pricing')
  await page.getByLabel('Success criteria').fill('Price exact\nEmpty cart supported')
  const reviewed = page.waitForResponse(
    async (r) =>
      r.url().endsWith('/api/goals') && r.ok() && (await r.json())[0]?.status === 'review',
  )
  await click('Start goal')
  const evidence = page.getByLabel('Acceptance evidence')
  await expect(evidence).toContainText('Review · Cycle 2', { timeout: 22000 })
  await expect(evidence).toContainText('Passed · Price verified again.')
  await expect(evidence).toContainText('Passed · Empty cart verified.')
  await expect(page.getByRole('button', { name: 'Review delivery' })).toBeVisible()
  const [goal] = await (await reviewed).json()
  const steps = goal.steps
  expect(steps.map((s: { role: string }) => s.role)).toEqual([
    'Lead',
    'Builder',
    'Tester',
    'Reviewer',
    'Builder',
    'Tester',
    'Reviewer',
  ])
  const crew = page.getByLabel('Cycle sessions')
  await expect(crew).not.toContainText('Lead')
  await crew.getByLabel('Session cycle').click()
  await page.getByRole('option', { name: 'Cycle 1', exact: true }).click()
  await expect(crew).toContainText('Lead')
  await expect(crew).toContainText('Needs revision')
  await click('Compare cycles')
  await expect(evidence).toContainText('Fixed')
  await expect(evidence).toContainText('Handle the empty cart.')
  expect(steps[3].verification.state).toBe('failed')
  expect(steps[4].prompt).toContain('Criterion 2 · Handle the empty cart.')
  expect(steps[5].prompt).toContain('Criterion 2 · Handle the empty cart.')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/criteria-review.png' })
  await page.setViewportSize({ width: 320, height: 800 })
  await expect(evidence).toBeVisible()
  expect(await evidence.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await click('Open Cycle 1 reviewer transcript')
  await expect(page.locator('.inspector')).toContainText('Handle the empty cart.')
})

test('an exit-zero rerun that skips the failed test cannot reach delivery review', async ({
  page,
}) => {
  await page.goto('/')
  const open = () => page.getByTitle('Goals', { exact: true }).click()
  await open()
  await page.getByRole('button', { name: 'New goal' }).click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Verify named reruns')
  await page.getByLabel('Desired result').fill('Protect cart prices')
  await page.getByLabel('Success criteria').fill('Clamp excess discount')
  await page.getByRole('combobox', { name: 'Maximum cycles' }).click()
  await page.getByRole('option', { name: '2', exact: true }).click()
  await page.getByRole('button', { name: 'Start goal' }).click()
  const evidence = page.getByLabel('Acceptance evidence')
  await expect(evidence).toContainText('Missing from the passing rerun', { timeout: 20000 })
  await page.reload()
  await open()
  await expect(evidence).toContainText('Missing from the passing rerun')
  await expect(page.getByLabel('Required named tests')).toHaveText('discount cannot create debt')
  await expect(page.getByRole('button', { name: 'Review delivery', exact: true })).toHaveCount(0)
  await expect(page.getByText(/0\/1 Tester checks/)).toBeVisible()
  await expect(
    page.getByLabel('Cycle sessions').getByRole('button', { name: /Tester/ }),
  ).toContainText('Needs revision')
  await expect(page.getByText('incomplete', { exact: true })).toBeVisible()
  await evidence.scrollIntoViewIfNeeded()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/missing-case.png' })
  await page.getByRole('button', { name: 'Incomplete rerun · Cycle 2' }).click()
  await expect(page.getByRole('tab', { name: 'Commands' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.inspector')).toContainText('pnpm test')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/rerun-inspector.png' })

  const sidebar = page.getByLabel('Delivery navigator')
  await expect(sidebar).toContainText('Cycle limit')
  const grip = page.getByRole('separator', { name: 'Resize Goal list' })
  await grip.press('Home')
  const rows = sidebar.locator('.goal-preset')
  await expect(rows).toHaveCount(3)
  await expect
    .poll(() =>
      rows.evaluateAll((nodes) =>
        nodes.every(
          (n) => n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1,
        ),
      ),
    )
    .toBe(true)
  if (process.env.FACTORY_EVIDENCE)
    await sidebar.screenshot({ path: process.env.FACTORY_EVIDENCE + '/goals-sidebar.png' })
  await sidebar.getByRole('button', { name: 'Find a goal' }).click()
  const search = sidebar.getByLabel('Filter goals')
  await search.fill('unknown')
  await expect(sidebar.getByRole('status')).toContainText('No matching goals')
  await search.fill('cycle limit')
  await expect(sidebar.getByRole('button', { name: 'Verify named reruns' })).toBeVisible()
  await search.press('Escape')
  await expect(sidebar.getByRole('button', { name: 'Find a goal' })).toBeFocused()
  const templates = sidebar.getByRole('button', { name: 'Templates' })
  await templates.click()
  await expect(rows).toHaveCount(0)
  await templates.click()
  const preset = sidebar.getByRole('button', { name: 'Performance investigation' })
  await preset.hover()
  await expect(page.getByRole('tooltip')).toContainText('Verify output parity')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/goals-preview.png' })
  await preset.click()
  await expect(page.getByLabel('Goal title')).toHaveValue('Performance investigation')
  await expect(page.getByLabel('Success criteria')).toHaveValue(/output parity/)
})

test('empty discovery overrules a clean diff and PASS and sends the evidence back to Builder', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Goals', { exact: true }).click()
  await page.getByRole('button', { name: 'New goal', exact: true }).click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Correct empty discovery')
  await page.getByLabel('Desired result').fill('Check the discount boundary')
  await page.getByLabel('Success criteria').fill('Zero is retained')
  const reviewed = page.waitForResponse(
    async (r) =>
      r.url().endsWith('/api/goals') && r.ok() && (await r.json())[0]?.status === 'review',
  )
  await page.getByRole('button', { name: 'Start goal', exact: true }).click()
  const [goal] = await (await reviewed).json()
  expect(goal.steps.map((s: { role: string }) => s.role)).toEqual([
    'Lead',
    'Builder',
    'Tester',
    'Reviewer',
    'Builder',
    'Tester',
    'Reviewer',
  ])
  expect(goal.steps[2].verification.state).toBe('missing')
  expect(goal.steps[4].prompt).toContain('No tests executed')
  expect(goal.steps[5].verification.state).toBe('checked')
  await expect(page.getByRole('button', { name: 'Review delivery' })).toBeVisible()
  await page.getByRole('button', { name: /Tester · Cycle 1.*missing/ }).click()
  await expect(page.getByText(/No tests executed · pnpm test/).first()).toBeVisible()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/empty-discovery.png' })
})

test('a skipped Lead reproduction blocks automatic approval even after green reports', async ({
  page,
}) => {
  await page.goto('/')
  const open = () => page.getByTitle('Goals', { exact: true }).click()
  await open()
  await page.getByRole('button', { name: 'New goal' }).click()
  await page.getByLabel('Goal title').fill('Verify Lead reproduction')
  await page.getByLabel('Desired result').fill('Preserve the original checkout case')
  await page.getByLabel('Success criteria').fill('No negative balances')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByLabel('Team pipeline').click()
  await page.getByRole('option', { name: 'Automatic review' }).click()
  await page.getByLabel('Maximum cycles').click()
  await page.getByRole('option', { name: '2', exact: true }).click()
  await page.getByRole('button', { name: 'Start goal' }).click()
  await expect(page.getByLabel('Delivery navigator')).toContainText('Cycle limit', {
    timeout: 32000,
  })
  await page.reload()
  await open()
  const reruns = page.getByLabel('Pending test reruns')
  await expect(reruns).toContainText('Lead')
  await expect(reruns).toContainText('Missing from the passing rerun')
  await expect(reruns.getByLabel('Required named tests')).toHaveText('checkout minimum')
  await expect(page.getByText('Automatically approved locally')).toHaveCount(0)
  await reruns.scrollIntoViewIfNeeded()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/lead-skipped.png' })
  await reruns.getByRole('button', { name: 'Failure · Cycle 1' }).click()
  await expect(page.getByRole('tab', { name: 'Commands' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.inspector')).toContainText('cat price.mjs')
  await expect(page.locator('.inspector')).toContainText('pnpm test')
  await page.getByTitle('Close session', { exact: true }).click()
  await page.getByRole('button', { name: /Guide one more cycle/ }).click()
  await page
    .getByLabel('Instructions for next cycle')
    .fill('Restore the case and retain all existing tests.')
  await page.getByRole('button', { name: 'Add cycle 3' }).click()
  await expect(page.getByText('Automatically approved locally')).toBeVisible({ timeout: 20000 })
  await expect(reruns).toHaveCount(0)
  await expect(page.getByText(/3\/3 Tester checks/)).toBeVisible()
})

test('automatic review pauses when the same Lead test remains skipped without a cycle limit', async ({
  page,
}) => {
  const open = () => page.getByTitle('Goals', { exact: true }).click()
  await page.goto('/')
  await open()
  await page.getByRole('button', { name: 'New goal' }).click()
  await page.getByLabel('Goal title').fill('Verify Lead reproduction')
  await page.getByLabel('Desired result').fill('Preserve the original checkout case')
  await page.getByLabel('Success criteria').fill('No negative balances')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await expect(page.getByLabel('Team pipeline')).toHaveText('Automatic review')
  await expect(page.getByLabel('Maximum cycles')).toHaveText('No maximum')
  await page.getByRole('button', { name: 'Start goal' }).click()
  const stalled = page.getByLabel('Repeated check failure')
  await expect(stalled).toContainText('Missing named pass · checkout minimum', { timeout: 24000 })
  await page.reload()
  await open()
  await expect(stalled).toContainText('checkout minimum')
  await expect(page.getByText('Automatically approved locally')).toHaveCount(0)
  await page
    .getByLabel('Additional guidance')
    .fill('Restore the case and retain all existing tests.')
  await page.getByRole('button', { name: /Resume with cycle/ }).click()
  await expect(page.getByText('Automatically approved locally')).toBeVisible({ timeout: 20000 })
  await expect(stalled).toHaveCount(0)
})

test('No maximum survives reload and pauses for repeated failures', async ({ page }) => {
  await page.goto('/')
  const open = () => page.getByTitle('Goals', { exact: true }).click()
  await open()
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('New goal')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await click('Use standard delivery')
  await page.getByLabel('Goal title').fill('Stall checkout verification')
  await page
    .getByLabel('Desired result')
    .fill('Stall checkout verification until the repeated failure is investigated')
  await page.getByLabel('Success criteria').fill('Discounts cannot make the total negative')
  await expect(page.getByRole('combobox', { name: 'Maximum cycles' })).toHaveText('No maximum')
  await expect(page.getByText(/Uses quota until/)).toBeVisible()
  const request = page.waitForRequest(
    (r) => r.url().endsWith('/api/goals') && r.postDataJSON()?.action === 'start',
  )
  await click('Start goal')
  expect((await request).postDataJSON().input.budget).toBeNull()
  const failure = page.getByLabel('Repeated check failure')
  await expect(failure).toContainText('-10 !== 0', { timeout: 20000 })
  await page.reload()
  await open()
  await expect(page.getByText('Cycle 2 · No maximum', { exact: true })).toBeVisible()
  await expect(failure).toContainText('pnpm test')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/no-maximum.png' })
  await page.getByLabel('Additional guidance').fill('Verify clamping before retrying.')
  await click('Resume with cycle 3')
  await expect(page.getByRole('button', { name: 'Review delivery' })).toBeVisible({
    timeout: 16000,
  })
  await expect(page.getByText('Cycle 3 · No maximum', { exact: true })).toBeVisible()
})

test('green tests with an unchanged acceptance gap prompt a pivot, then pause until guidance', async ({
  page,
}) => {
  await page.goto('/')
  const open = () => page.getByTitle('Goals', { exact: true }).click()
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await open()
  await click('New goal')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await click('Use standard delivery')
  await page.getByLabel('Goal title').fill('Enforce criterion retries')
  await page.getByLabel('Desired result').fill('Repeat empty cart gap')
  await page.getByLabel('Success criteria').fill('Exact pricing\nEmpty cart supported')
  await page.getByRole('combobox', { name: 'Maximum cycles' }).click()
  await page.getByRole('option', { name: 'No maximum' }).click()
  const paused = page.waitForResponse(
    async (r) =>
      r.url().endsWith('/api/goals') && r.ok() && (await r.json())[0]?.status === 'paused',
  )
  await click('Start goal')
  const [goal] = await (await paused).json()
  expect(goal.cycle).toBe(3)
  expect(
    goal.steps.find((s: { cycle: number; role: string }) => s.cycle === 3 && s.role === 'Builder')
      .prompt,
  ).toContain('Change approach.')
  await page.reload()
  await open()
  const failure = page.getByLabel('Repeated acceptance gap')
  await expect(failure).toContainText('Criterion 2 · Handle the empty cart.')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/acceptance-pivot.png' })
  await page.getByLabel('Additional guidance').fill('Try a zero subtotal before discounts.')
  await click('Resume with cycle 4')
  await expect(page.getByRole('button', { name: 'Review delivery' })).toBeVisible({
    timeout: 16000,
  })
  await expect(failure).toHaveCount(0)
})
