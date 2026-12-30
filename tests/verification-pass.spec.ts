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
