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
