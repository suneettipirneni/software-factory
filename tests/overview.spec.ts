import { openView } from './fixtures/openView'
import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test('floor prepares a private manager draft and resumes it without sending', async ({
  page,
}, info) => {
  const starts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.url())
  })
  await page.goto('/')
  await openView(page, 'Factory floor')
  const panel = page.locator('.quick-draft')
  const manager = (await panel.getByText(/ · Delivery manager$/).innerText()).split(' · ')[0]
  const field = panel.getByRole('textbox')
  const open = panel.getByRole('button', { name: 'Open in Team' })
  await field.fill('A'.repeat(2001))
  await expect(open).toBeDisabled()
  await expect(panel.getByRole('button', { name: 'New session' })).toBeEnabled()
  const body = 'Make the checkout work for pickup orders.'
  await field.fill(body)
  await page.screenshot({ path: info.outputPath('draft.png') })
  await page.setViewportSize({ width: 320, height: 760 })
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: info.outputPath('draft-mobile.png') })
  await open.click()
  const message = page.getByLabel('Team message', { exact: true })
  await expect(message).toHaveText(body)
  await expect(page.getByRole('heading', { name: 'Message ' + manager, exact: true })).toBeVisible()
  await message.fill('Keep the existing delivery flow too.')
  await page.setViewportSize({ width: 1440, height: 900 })
  await openView(page, 'Factory floor')
  await panel.getByRole('button', { name: 'Resume draft' }).click()
  await expect(message).toHaveText('Keep the existing delivery flow too.')
  await expect(page.getByRole('heading', { name: 'Message ' + manager, exact: true })).toBeVisible()
  expect(starts).toEqual([])
})
