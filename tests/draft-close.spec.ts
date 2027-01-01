import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

for (const width of [320, 1440]) {
  test(`double-clicking the discard X keeps Goal drafts open at ${width}px`, async ({ page }) => {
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
    const discard = button('Discard Inventory')
    await discard.click()
    await expect(button('Keep draft')).toBeFocused()

    // Both presses land at one screen point even if the first replaces the button.
    const close = button('Close')
    await close.hover()
    const box = (await close.boundingBox())!
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)

    const list = page.getByRole('dialog', { name: 'Goal drafts', exact: true })
    await expect(list).toBeVisible()
    await expect(list).toContainText('1 of 30 saved')
    await expect(button('Edit Inventory')).toBeVisible()
    await expect(discard).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(button('Goal drafts')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(button('Edit Inventory')).toBeFocused()
  })
}
