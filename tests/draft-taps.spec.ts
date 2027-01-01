import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test('two presses on Save draft cannot open the template underneath', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Open navigation').click()
  await page.getByText('Goals', { exact: true }).first().click()
  await button('New goal').click()
  await page.getByLabel('Goal title').fill('Shipping')
  const save = button('Save draft')
  const box = (await save.boundingBox())!
  const press = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await press()
  await expect(save).toBeHidden()
  await press()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button('Goal drafts').click()
  await expect(button('Edit Shipping')).toBeFocused()
  await expect(page.getByRole('dialog')).toContainText('1 of 30')
})
