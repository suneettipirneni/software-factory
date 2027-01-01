import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test.use({ locale: 'en-US', timezoneId: 'America/Los_Angeles' })

test('a Team message acknowledged after local midnight includes its date', async ({
  page,
  baseURL,
}) => {
  // Both clock readings fall on January 1 in UTC.
  const created = '2026-01-01T07:58:00.000Z'
  await page.clock.setFixedTime(new Date('2026-01-01T07:59:00Z'))
  const headers = { Origin: baseURL!, 'X-Factory': '1' }
  const { project: repo, rootPin } = await (
    await page.request.post('/api/info', { headers, data: {} })
  ).json()
  const post = {
    repo,
    channel: 'general',
    id: 'midnight',
    author: 'You',
    body: 'Release notes',
    created: Date.parse(created),
  }
  const saved = await page.request.post('/api/state', {
    headers,
    data: { key: 'team', value: [post] },
  })
  expect(saved.ok()).toBeTruthy()
  await page.goto('/#root=' + rootPin + '&team=1')
  const row = page.locator('article[data-message-id="midnight"]')
  const time = row.locator('time')
  await expect(time).toHaveText('11:58 PM')
  await expect(time).toHaveAttribute('datetime', created)
  await expect(time).toHaveAttribute('title', /12\/31\/2025.*11:58:00\sPM/)

  await page.clock.setFixedTime(new Date('2026-01-01T08:01:00Z'))
  await row.getByTitle('Acknowledge', { exact: true }).click()
  await expect(row.getByLabel('Acknowledged', { exact: true })).toBeVisible()
  await expect(time).toHaveText(/Dec 31.*11:58\sPM/)
  await expect(time).toHaveAttribute('datetime', created)
})
