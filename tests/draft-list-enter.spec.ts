import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

for (const width of [320, 1440]) {
  test(`held Enter on Close leaves Drafts ready for a fresh press at ${width}px`, async ({ page }) => {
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
    const edit = button('Edit Inventory')
    const list = page.getByRole('dialog', { name: 'Goal drafts', exact: true })
    await expect(edit).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(button('Close')).toBeFocused()

    await page.keyboard.down('Enter')
    await expect(drafts).toBeFocused()
    // A second down without a keyup repeats the original Close gesture.
    await page.keyboard.down('Enter')
    await page.keyboard.up('Enter')
    await expect(list).toBeHidden()
    await expect(drafts).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(edit).toBeFocused()
    await expect(list).toContainText('1 of 30 saved')
    await expect(edit).toContainText('Check the checkout')
  })
}
