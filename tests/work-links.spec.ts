import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
import { initialTasks } from '../src/tasks/data'

test('link work in Team and open a live project issue or session without invoking an agent', async ({
  page,
  baseURL,
  context,
}, info) => {
  const headers = { Origin: baseURL!, 'X-Factory': '1' }
  const { project } = await (await page.request.post('/api/info', { headers, data: {} })).json()
  const tasks = [
    { ...initialTasks[0], repo: project, title: 'Check guest capacity on mobile', id: 42 },
  ]
  expect(
    (await page.request.post('/api/state', { headers, data: { key: 'tasks', value: tasks } })).ok(),
  ).toBeTruthy()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const starts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.url())
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.getByTitle('Board', { exact: true }).click()
  await button('New issue').click()
  await page.getByLabel('Issue title').fill('Prevent double bookings at capacity')
  await page.getByRole('dialog').getByRole('button', { name: 'Create issue' }).click()
  await page.getByText('Prevent double bookings at capacity').click()
  await button('Copy issue link').click()
  const url = await page.evaluate(() => navigator.clipboard.readText())
  await page.keyboard.press('Escape')
  const team = () => page.getByTitle('Team', { exact: true }).click()
  await team()
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('I traced the booking conflict in ' + url + '. The original investigation is in')
  await field.press('End')
  await button('Link work').click()
  await page.getByLabel('Find work').fill('guest capacity')
  await page.screenshot({ path: info.outputPath('picker.png') })
  await page.getByRole('button', { name: /Check guest capacity on mobile/ }).click()
  await expect(field).toContainText('SF-42')
  await page.locator('.team-post').click()
  const issue = page
    .locator('article')
    .filter({ hasText: 'I traced the booking conflict' })
    .locator('[data-work-link="ISS-1"]')
  const session = page.locator('[data-work-link="SF-42"]')
  await expect(issue).toHaveCount(1)
  await expect(issue).toContainText('Backlog')
  await expect(session).toContainText('Check guest capacity')
  await page.mouse.move(2, 2)
  await expect(page.getByText('Copied to clipboard')).toHaveCount(0, { timeout: 8000 })
  await page.screenshot({ path: info.outputPath('cards.png') })
  await session.getByText('Check guest capacity on mobile').click()
  await expect(page.locator('.inspector')).toContainText('Check guest capacity')
  await page.getByTitle('Close session').click()
  await issue.getByText('Prevent double bookings at capacity').click()
  await page.getByLabel('Issue title').fill('Protect the last seat during checkout')
  await button('Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await team()
  await expect(issue).toContainText('Protect the last seat during checkout')
  await page.reload()
  await team()
  await expect(issue).toContainText('Protect the last seat during checkout')
  await page.setViewportSize({ width: 320, height: 740 })
  await page.screenshot({ path: info.outputPath('cards-mobile.png') })
  for (const card of [issue, session]) {
    await expect(card).toBeVisible()
    expect(await card.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  }
  expect(starts).toHaveLength(0)
})
