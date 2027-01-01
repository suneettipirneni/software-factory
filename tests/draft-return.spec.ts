import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

for (const width of [320, 1440]) {
  test(`draft editor returns through the list to its launcher at ${width}`, async ({ page }) => {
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
    await button('Goal drafts').click()
    await button('Edit Inventory').click()
    await page.getByLabel('Desired result').fill('Unsaved change')
    await page.keyboard.press('Escape')
    await expect(button('Edit Inventory')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(button('Goal drafts')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(button('Edit Inventory')).toBeFocused()
  })
}
