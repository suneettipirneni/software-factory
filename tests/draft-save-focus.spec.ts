import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

for (const width of [320, 1440]) {
  test(`saving an edited draft lets Enter reopen Drafts at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    if (width === 320) {
      await button('Open navigation').click()
      await page.getByText('Goals', { exact: true }).first().click()
    } else await page.getByTitle('Goals', { exact: true }).click()

    await button('New goal').click()
    await page.getByLabel('Goal title').fill('Inventory')
    await button('Save draft').click()
    await expect(button('New goal')).toBeFocused()

    const drafts = button('Goal drafts')
    await drafts.click()
    await button('Edit Inventory').click()
    await page.getByLabel('Desired result').fill('Check the checkout')
    await button('Save draft').click()
    await expect(drafts).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(button('Edit Inventory')).toBeFocused()
    await expect(button('Edit Inventory')).toContainText('Check the checkout')
    await expect(page.getByText(/1 of 30 saved/)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(drafts).toBeFocused()
  })
}
