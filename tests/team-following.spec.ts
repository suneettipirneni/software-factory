import { test, expect, type Page } from '@playwright/test'
import type { TeamPost, TeamFollow } from '../shared/contracts'

test('follow a thread, catch up from Inbox after a fresh launch and unfollow from Team', async ({
  page,
  browser,
  baseURL,
}) => {
  const repo = 'local/following-fixture'
  const root: TeamPost = {
    repo,
    id: 'topic',
    author: 'You',
    channel: 'general',
    body: 'Audit checkout',
    created: 1,
  }
  const team: TeamPost[] = [root]
  let teamRead: string[] = []
  let teamFollows: TeamFollow[] = []
  async function launch(page: Page) {
    await page.route('**/api/info', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), project: repo } })
    })
    await page.route('**/api/state', (route) => {
      const data = route.request().postDataJSON()
      if (data.key === 'teamFollows') teamFollows = data.value
      if (data.key === 'teamRead') teamRead = data.value
      return route.fulfill({
        json: data.key ? { revision: '1' } : { tasks: [], team, teamRead, teamFollows },
      })
    })
    for (const name of ['notices', 'goals'])
      await page.route('**/api/' + name, (route) => route.fulfill({ json: [] }))
    await page.goto('/')
  }
  const firstLaunch = await browser.newContext({ baseURL })
  try {
    const first = await firstLaunch.newPage()
    await launch(first)
    await first.getByTitle('Team', { exact: true }).click()
    await first.getByTitle('Follow thread', { exact: true }).click()
    await expect(first.getByTitle('Unfollow thread', { exact: true })).toBeVisible()
    await expect
      .poll(() => teamFollows.map((row) => [row.repo, row.channel, row.root]))
      .toEqual([[repo, root.channel, root.id]])
  } finally {
    await firstLaunch.close()
  }
  for (let i = 0; i < 20; i++)
    team.push({
      ...root,
      id: 'r' + i,
      parent: root.id,
      author: 'Lee',
      body: 'Result ' + i,
      created: i + 2,
    })
  team.push({ ...team[1], repo: 'elsewhere', body: 'Foreign reply' })
  await launch(page)
  await page.getByTitle('Team inbox').click()
  const inbox = page.locator('.team-inbox')
  await inbox.getByRole('button', { name: /^Following/ }).click()
  await expect(inbox).not.toContainText('Foreign reply')
  await inbox.getByRole('button', { name: /20 unread/ }).click()
  await expect(page.locator('.team-location')).toContainText('Thread · #general')
  const target = page.locator('.team-message[data-jump]')
  await expect(target).toContainText('Result 0')
  await expect(target).toBeInViewport()
  await expect.poll(() => teamRead.length).toBe(20)
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  const following = page.locator('.team-channels').getByRole('button', { name: 'Following' })
  await following.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Caught up')
  team.push({ ...team[1], id: 'late', body: 'Late response', created: 99 })
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await following.click()
  await expect(dialog).toContainText('1 unread')
  await dialog.getByTitle('Mark thread read').click()
  await expect(dialog).toContainText('Caught up')
  await expect.poll(() => teamRead.length).toBe(21)
  await dialog.getByTitle('Unfollow thread').click()
  await expect(dialog).toContainText('Follow a message')
  await expect.poll(() => teamFollows.length).toBe(0)
  await page.reload()
  await page.getByTitle('Team inbox').click()
  await inbox.getByRole('button', { name: /^Following/ }).click()
  await expect(inbox).toContainText('Follow a message')
})
