import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

for (const width of [320, 1440]) {
  test(`Release audit stays closed through Enter release at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    if (width === 320) {
      await button('Open navigation').click()
      await page.getByText('Goals', { exact: true }).first().click()
    } else await page.getByTitle('Goals', { exact: true }).click()

    const launcher = button('Release audit')
    await launcher.click()
    const title = page.getByLabel('Goal title')
    await expect(title).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(button('Close')).toBeFocused()
    await page.keyboard.down('Enter')
    await expect(launcher).toBeFocused()
    await page.keyboard.down('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.keyboard.up('Enter')
    await expect(launcher).toBeFocused()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.keyboard.press('Enter')
    await expect(title).toBeFocused()
    await expect(title).toHaveValue('Release audit')

    await page.keyboard.press('Escape')
    await launcher.hover()
    const tooltip = page.locator('[data-slot="tooltip-content"]')
    await expect(tooltip).toBeVisible()
    await expect.poll(async () => {
      const rect = await tooltip.boundingBox()
      return rect && rect.x >= 0 && rect.x + rect.width <= width
    }).toBe(true)
  })
}
