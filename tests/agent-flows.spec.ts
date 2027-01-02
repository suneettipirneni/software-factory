import { openView } from './fixtures/openView'
import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test('compose, validate and reuse agent flows in Goals', async ({ page }) => {
  page.on('pageerror', (error) => {
    throw error
  })
  await page.goto('/')
  await openView(page, 'Teams')
  await page.getByRole('button', { name: /Hill climbing/ }).click()
  const dialog = page.getByRole('dialog')
  const save = dialog.getByRole('button', { name: 'Save team' })
  await dialog.getByLabel('Metric key').fill('invalid metric')
  await expect(save).toBeDisabled()
  await dialog.getByLabel('Metric key').fill('duration_ms')
  await dialog.getByLabel('Move step 2 up').press('Enter')
  await expect(dialog.getByRole('alert')).toContainText('Start with')
  await dialog.getByLabel('Move step 1 down').press('Enter')
  await dialog.getByLabel('Agent 2').click()
  // Ineligible managers and testers cannot be selected for an editing step.
  await expect(page.getByRole('option', { name: 'Tester', exact: true })).toHaveCount(0)
  await expect(page.getByRole('option', { name: 'Lead', exact: true })).toHaveCount(0)
  await page.getByRole('option', { name: 'Builder', exact: true }).click()
  await dialog.getByText('Add independent check').click()
  await dialog.getByLabel('Brief 4').fill('Check keyboard support')
  await dialog.getByLabel('Remove step 4').click()
  await expect(dialog).toContainText('up to 7 turns')
  await save.click()
  await page.reload()
  await openView(page, 'Teams')
  const team = page.locator('.team-plan').filter({ hasText: 'duration_ms' })
  await team.getByTitle('Duplicate Hill climbing').click()
  await expect(dialog.getByLabel('Metric key')).toHaveValue('duration_ms')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Test-driven development/ }).click()
  await page.setViewportSize({ width: 390, height: 760 })
  await expect(dialog).toContainText('up to 9 turns')
  expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBeTruthy()
  await save.click()
  await page.setViewportSize({ width: 1280, height: 860 })
  await team.getByText('Use in goal').click()
  await expect(page.getByLabel('Maximum trials')).toBeVisible()
  await expect(dialog).toContainText('duration_ms')
  await page.getByLabel('Goal title').fill('Verify baseline')
  await page.getByLabel('Desired result').fill('Measure latency')
  await page.getByLabel('Success criteria').fill('Correct response')
  await page.getByRole('button', { name: 'Start goal' }).click()
  await expect(page.getByLabel('Flow evidence')).toContainText('Missing FACTORY_METRIC', {
    timeout: 15000,
  })
})
