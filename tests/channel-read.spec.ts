import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
import { join } from 'node:path'

test('a long answer clears on screen, with offscreen and other channel receipts still independent', async ({
  page,
  baseURL,
}) => {
  const headers = { Origin: baseURL!, 'X-Factory': '1' }
  const info = await page.request.post('/api/info', { headers, data: {} })
  const { project: repo } = await info.json()
  const question = {
    repo,
    channel: 'general',
    author: 'You',
    created: 1,
    id: 'original',
    body: 'How did the release audit go?',
  }
  const answer = {
    ...question,
    author: 'Reviewer',
    parent: 'original',
    id: 'discussion-early',
    created: 2,
    body: 'The release audit passed.',
  }
  const history = Array.from({ length: 70 }, (_, i) => 'Result ' + (i + 1) + ' verified').join(
    '\n\n',
  )
  const team = [
    question,
    answer,
    { ...answer, id: 'discussion-long', created: 3, body: history },
    { ...question, id: 'other', channel: 'engineering' },
    {
      ...answer,
      id: 'discussion-other',
      channel: 'engineering',
      parent: 'other',
      body: 'Separate engineering note',
    },
  ]
  const save = await page.request.post('/api/state', {
    headers,
    data: { key: 'team', value: team },
  })
  expect(save.ok()).toBeTruthy()
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await expect(page.getByText('Result 70 verified', { exact: true })).toBeInViewport()
  const menu = page.getByTitle('Unread messages', { exact: true })
  await expect(menu).toHaveAccessibleName('Unread messages · 1')
  await menu.click()
  const list = page.getByRole('dialog', { name: 'Unread messages' })
  await expect(list.getByRole('button', { name: /The release audit passed/ })).toBeFocused()
  await expect(list).not.toContainText('Separate engineering note')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'channel-unread.png') })
  await list.getByRole('button', { name: 'Mark channel read' }).click()
  await expect(list).toContainText('caught up')
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(menu).toHaveAccessibleName('Unread messages · 0')
  await expect(
    page
      .locator('.team-channels button')
      .filter({ hasText: 'engineering' })
      .locator('.unread-count'),
  ).toHaveText('1')
})
