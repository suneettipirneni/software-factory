import { test, expect } from '@playwright/test'
test('CLI setup can be retried with an unsubmitted session intact', async ({ page }) => {
  let ready = false,
    launches = 0
  await page.route('**/api/info', async (r) => {
    const response = await r.fetch()
    const current = await response.json()
    if (r.request().postDataJSON().refresh) ready = true
    return r.fulfill({
      response,
      json: ready
        ? current
        : {
            ...current,
            runnerStatus: {
              phase: 'unavailable',
              reason: 'Codex CLI not found. Check your PATH and workspace.',
            },
          },
    })
  })
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) launches++
  })
  await page.addInitScript(() => localStorage.setItem('factory.skipWelcome', '1'))
  await page.goto('/')
  await expect(page.getByTitle('Check local Codex setup')).toBeVisible()
  await page.getByLabel('New session', { exact: true }).click()
  const title = page.getByLabel('Session title')
  await title.fill('Review the new search UI')
  const run = page.getByRole('button', { name: 'Run with Codex' })
  await expect(run).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Add to queue' })).toBeEnabled()
  await page.getByRole('button', { name: 'Check again' }).click()
  await expect(run).toBeEnabled()
  await expect(title).toHaveValue('Review the new search UI')
  expect(launches).toBe(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.floor.ready')).toBeVisible({ timeout: 20000 })
})
