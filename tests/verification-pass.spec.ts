import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'

test('an unverified patch gets one visible verification pass in the same session', async ({
  page,
}) => {
  let launches = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/api/start')) launches++
  })
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Depth fixture normal')
  await page.getByLabel('Access', { exact: true }).click()
  await page.getByRole('option', { name: 'Workspace write' }).click()
  await expect(page.getByText(/one extra turn to verify edits/)).toBeVisible()
  await page.getByText('Run with Codex', { exact: true }).click()
  const log = page.locator('.inspector .log')
  await expect(log).toContainText('Checked boundaries.', { timeout: 15000 })
  await expect(log).toContainText('Checking the latest changes')
  await expect(log).not.toContainText('Behavioral verification incomplete')
  expect(launches).toBe(1)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/verification-pass.png' })
})

test('an unverified patch stays visible in review after the agent claims success', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Depth fixture unresolved')
  await page.getByLabel('Access', { exact: true }).click()
  await page.getByRole('option', { name: 'Workspace write' }).click()
  await page.getByText('Run with Codex', { exact: true }).click()
  const log = page.locator('.inspector .log')
  await expect(log).toContainText('Checked boundaries.', { timeout: 15000 })
  await expect(log).toContainText('Verification needed')
  await expect(log).not.toContainText('Ready for review')
  await page.getByRole('tab', { name: 'Review' }).click()
  await expect(page.locator('.delivery-scroll')).toContainText('No passing behavioral check')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/verification-gap.png' })
  await page.getByRole('button', { name: 'Record evidence' }).click()
  await expect(page.locator('#evidence')).toBeFocused()
})

test('a passing suite does not hide unfinished plan steps', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Depth fixture already checked open plan')
  await page.getByLabel('Access', { exact: true }).click()
  await page.getByRole('option', { name: 'Workspace write' }).click()
  await page.getByText('Run with Codex', { exact: true }).click()
  await expect(page.locator('.inspector .log')).toContainText('Verification needed', {
    timeout: 15000,
  })
  await page.getByRole('tab', { name: 'Review' }).click()
  const warning = page
    .locator('.delivery-scroll [role="status"]')
    .filter({ hasText: 'Verification needed' })
  await expect(warning).toContainText('Exercise refund path')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/verification-plan.png' })
})
