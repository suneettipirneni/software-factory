import { test, expect } from '@playwright/test'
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
