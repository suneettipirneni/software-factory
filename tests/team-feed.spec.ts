import { expect, test } from '@playwright/test'

test('a channel assignment reports back, survives reload and opens its original thread', async ({
  page,
  baseURL,
}) => {
  for (const key of ['tasks', 'team', 'teamRead']) {
    const saved = await page.request.post('/api/state', {
      headers: { Origin: baseURL!, 'X-Factory': '1' },
      data: { key, value: [] },
    })
    expect(saved.ok()).toBeTruthy()
  }
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page.getByLabel('Team message').fill('Check the checkout path')
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await page.getByTitle('Delegate with thread context').click()
  await page.getByRole('tab', { name: 'Codex', exact: true }).click()
  await page.getByLabel('Session title').fill('Confirm workspace')
  await page.getByText('Run with Codex', { exact: true }).click()
  await expect(page.locator('.inspector .log')).toContainText('Factory ready', { timeout: 18000 })
  await page.getByTitle('Session actions').click()
  await page.getByText('Open team thread', { exact: true }).click()
  await expect(page.locator('.team-location')).toContainText('Thread · #general')
  await expect(page.locator('.team-message').first()).toContainText('Check the checkout path')
  await expect(page.locator('.team-message').last()).toContainText('Factory ready')
  await page.reload()
  await page.getByTitle('Team inbox').click()
  await page.locator('.inbox-items button').filter({ hasText: 'Confirm workspace' }).click()
  await page.getByRole('button', { name: 'Review delivery', exact: true }).click()
  await expect(page.locator('.inspector h2')).toContainText('Confirm workspace')
  await expect(page.locator('.delivery')).toBeVisible()
})
