import { expect } from '@playwright/test'

// The benchmark has already opened #general. Release an actual polling
// response while the other destination has focus, then inspect the renderer.
export async function checkDraftJourney(page, update, seq, width) {
  await page.setViewportSize({ width, height: 900 })
  const channels = page.locator('.team-channels')
  const general = channels.getByRole('button', { name: /^general/i })
  const engineering = channels.getByRole('button', { name: /^engineering/i })
  const field = page.getByLabel('Team message', { exact: true })
  const search = page.getByRole('searchbox', { name: 'Search messages' })
  const query = 'batch 12 at ' + width
  async function replaceDraft(text) {
    await field.focus()
    await field.press('ControlOrMeta+a')
    await field.press('Backspace')
    await expect(field).toHaveText('')
    await field.pressSequentially(text)
    await expect(field).toHaveText(text)
  }
  await replaceDraft('Check batch 12')
  await engineering.click()
  await expect(field).not.toHaveText('Check batch 12')
  await replaceDraft('Separate engineering draft')
  await search.fill('no matching message ' + width)
  await page.waitForFunction(() => !!window.release)
  await page.evaluate((row) => window.release(row), { ...update(seq), text: 'Confirmed ' + query })
  await page.waitForFunction(() => !!window.release)
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('no matching message ' + width)
  await expect(field).toHaveText('Separate engineering draft')
  await general.focus()
  await general.press('Enter')
  await expect(general).toBeFocused()
  await expect(field).toHaveText('Check batch 12')
  await search.fill(query)
  const hits = page.getByRole('log').locator('[data-message-id]')
  await expect(hits).toHaveCount(2)
  await expect(hits.first()).toHaveAttribute('data-message-id', 'post-5988')
  await expect(hits.last()).toHaveAttribute('data-message-id', 'work-benchmark-' + seq)
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()
  await expect(field).toHaveText('Check batch 12')
}
