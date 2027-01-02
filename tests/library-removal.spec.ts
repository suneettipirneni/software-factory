import { openView } from './fixtures/openView'
import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

for (const width of [320, 1440]) {
  test(`shared reference removal opens on Cancel at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    if (width === 320) {
      await button('Open navigation').click()
      await page.getByText('Knowledge', { exact: true }).first().click()
    } else await openView(page, 'Knowledge')
    const manage = button('Manage Review standards')
    await manage.click()
    await page.getByRole('menuitem', { name: 'Remove', exact: true }).click()
    const remove = button('Remove reference')
    await expect(button('Cancel')).toBeFocused()
    await expect(remove).toBeDisabled()
    const permission = page.getByRole('checkbox', {
      name: 'Remove this resource from all projects',
    })
    await permission.click()
    await expect(remove).toBeEnabled()
    await permission.click()
    await expect(remove).toBeDisabled()
    await page.keyboard.press('Tab')
    await expect(button('Cancel')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(manage).toBeFocused()
  })
}
