import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test('review notification leaves session tabs operable while resizing', async ({ page }) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page.getByLabel('Team message', { exact: true }).fill('Check the checkout discount')
  await page.getByRole('button', { name: /^Post( only)?$/ }).click()
  await page.getByTitle('Delegate with thread context').click()
  await page.getByLabel('Session title', { exact: true }).fill('Clamp checkout discounts')
  await page.getByRole('button', { name: 'Run with Codex' }).click()
  const inspector = page.getByRole('complementary', { name: 'Session details' })
  // A visible Team thread acknowledges its own messages and suppresses the toast.
  await inspector.getByTitle('Session actions').click()
  await page.getByText('Follow on factory floor', { exact: true }).click()
  const status = inspector.locator('.status')
  await expect(status).toHaveText(/Completed|In review/, { timeout: 15000 })
  if ((await status.textContent())?.trim() === 'Completed') {
    await inspector.getByRole('tab', { name: 'Review' }).click()
    await inspector.getByRole('button', { name: 'Reopen for review' }).click()
    await inspector.getByRole('tab', { name: 'Transcript' }).click()
  }
  const toast = page.getByRole('complementary', { name: 'Team notification' })
  await expect(toast).toHaveAttribute('data-kind', 'review')
  const tabs = inspector.locator('.session-tabs')
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(toast).toBeInViewport({ ratio: 0.99 })
    await expect
      .poll(async () => {
        const notice = await toast.boundingBox()
        const bar = await tabs.boundingBox()
        if (!notice || !bar) return false
        return width === 320 ? notice.y >= bar.y + bar.height : notice.x + notice.width <= bar.x
      })
      .toBe(true)
    await tabs.getByRole('tab', { name: 'Changes' }).click()
    await tabs.getByRole('tab', { name: 'Transcript' }).click()
    await expect(toast).toBeVisible()
  }
  await toast.getByRole('button', { name: 'Dismiss notification' }).click()
  await expect(toast).toHaveCount(0)
})
