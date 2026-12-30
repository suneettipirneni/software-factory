import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
test.use({ withArtifact: true })

test('a goal thread follows the current cycle and links to its exact Builder session', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.getByTitle('Goals', { exact: true }).click()
  await page.getByRole('button', { name: 'New goal' }).click()
  await page.getByLabel('Goal title').fill('Verify cart boundaries')
  await page.getByLabel('Desired result').fill('Enforce criterion retries')
  await page.getByLabel('Success criteria').fill('Price is correct\nEmpty cart works')
  await page.getByRole('button', { name: 'Start goal' }).click()
  await expect(page.getByText('Automatically approved locally', { exact: true })).toBeVisible({
    timeout: 32000,
  })
  await page.getByTitle('Team', { exact: true }).click()
  await page.locator('aside').getByText('goals', { exact: true }).click()
  await page
    .getByRole('button', { name: /\d+ replies/ })
    .first()
    .click()
  const panel = page.getByRole('region', { name: 'Delivery progress' })
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Cycle 2 of 2')
  await expect(panel).toContainText('3/3 Tester checks')
  await expect(panel).toContainText('2/2 met')
  await expect(panel).toContainText('Approved')
  await expect(panel.locator('.thread-stage')).toHaveCount(5)
  const checks = panel.getByRole('button', { name: /Acceptance/ })
  await checks.click()
  await expect(panel.getByText('Price is correct', { exact: false })).toBeHidden()
  await checks.click()
  await expect(panel.getByText('Price is correct', { exact: false })).toBeVisible()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/thread-progress.png' })
  const builder = panel.getByRole('button', { name: /Builder .*SF-/ })
  const code = (await builder.getAttribute('aria-label'))!.split(' · ').at(-1)!
  await builder.click()
  await expect(page.locator('.inspector')).toContainText(code)
})
