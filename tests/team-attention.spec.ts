import { test, expect } from '@playwright/test'
import type { Task } from '../src/tasks/types'

test('Needs you survives mark-read, filters by reason and opens the assignment thread', async ({
  page,
}) => {
  const repo = 'local/inbox-fixture'
  const task: Task = {
    id: 951,
    repo,
    title: 'Audit checkout',
    profile: 'Lee',
    source: 'Codex',
    agent: 'Codex',
    stage: 'Review',
    seconds: 0,
    branch: 'main',
    outcome: 'completed',
    entries: [],
  }
  const tasks = [
    task,
    { ...task, id: 952, title: 'Test runner', outcome: 'failed' },
    { ...task, id: 953, repo: 'elsewhere', title: 'Foreign project' },
  ]
  const root = {
    id: 'topic',
    repo,
    channel: 'release',
    author: 'You',
    body: 'Release question',
    created: 1,
  }
  const team = [
    root,
    { ...root, id: 'assigned', parent: root.id, assignment: true, task: 951, created: 2 },
  ]
  await page.route('**/api/info', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), project: repo } })
  })
  await page.route('**/api/state', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().key ? { revision: '1' } : { tasks, team },
    }),
  )
  await page.route('**/api/notices', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/goals', (route) => route.fulfill({ json: [] }))
  await page.goto('/')
  await expect(page.getByTitle('Team inbox')).toHaveAttribute(
    'aria-description',
    /2 need attention/,
  )
  await page.getByTitle('Team inbox').click()
  const inbox = page.locator('.team-inbox')
  await expect(inbox.locator('.inbox-items button')).toHaveCount(2)
  await expect(inbox).not.toContainText('Foreign project')
  await inbox.getByTitle('Mark all read').click()
  await expect(inbox.getByTitle('Mark all read')).toBeDisabled()
  await expect(inbox.locator('.inbox-items button')).toHaveCount(2)
  await inbox.getByRole('button', { name: /^Unread/ }).click()
  await expect(inbox).toContainText('All caught up')
  await inbox.getByRole('button', { name: /^Needs you/ }).click()
  await inbox.getByLabel('Action type').click()
  await page.getByRole('option', { name: 'Decision' }).click()
  await expect(inbox.locator('.inbox-items button')).toHaveCount(1)
  await inbox.getByLabel('Search inbox').fill('runner')
  await expect(inbox).toContainText('No matches')
  await inbox.getByLabel('Search inbox').fill('SF-951')
  await inbox.locator('.inbox-items button').filter({ hasText: 'Audit checkout' }).click()
  await expect(page.locator('.team-location')).toContainText('Thread · #release')
  await expect(page.locator('.team-message').first()).toContainText('Release question')
  await expect(page.getByRole('button', { name: 'Review delivery', exact: true })).toBeVisible()
})
