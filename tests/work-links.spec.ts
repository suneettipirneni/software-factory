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

test.use({ hasTouch: true })

test('complete work by title, preview and reopen inline codes alongside Markdown', async ({
  page,
  baseURL,
}, info) => {
  const headers = { Origin: baseURL!, 'X-Factory': '1' }
  const { project } = await (await page.request.post('/api/info', { headers, data: {} })).json()
  const tasks = ['Check guest capacity', 'Trace duplicate bookings'].map((title, i) => ({
    ...initialTasks[0],
    repo: project,
    title,
    id: 42 + i,
  }))
  expect(
    (await page.request.post('/api/state', { headers, data: { key: 'tasks', value: tasks } })).ok(),
  ).toBeTruthy()
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  await field.click()
  await page.keyboard.insertText('See session:')
  const options = page.getByRole('listbox', { name: 'Message suggestions' })
  await expect(options.getByRole('option')).toHaveCount(2)
  await page.screenshot({ path: info.outputPath('suggestions.png') })
  await field.press('ArrowDown')
  await expect(options.getByRole('option').last()).toHaveAttribute('aria-selected', 'true')
  await field.press('Escape')
  await expect(options).toHaveCount(0)
  await page.keyboard.insertText('guest')
  await expect(options.getByRole('option')).toContainText('Check guest capacity')
  await field.press('Tab')
  await expect(field.locator('[data-item=work]')).toHaveText('SF-42')
  await page.keyboard.insertText('and SF-')
  await options.getByRole('option', { name: /Trace duplicate/ }).click()
  await page.keyboard.insertText('with `SF-42` and [SF-43](https://example.com/).')
  await expect(field.locator('[data-item=work]')).toHaveCount(2)
  await page.getByRole('button', { name: 'Preview message' }).click()
  const preview = page.getByRole('dialog', { name: 'Message preview' })
  await expect(preview.locator('[data-work-code]')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await page.locator('.team-post').click()
  const message = page.locator('article').filter({ hasText: 'See SF-42' })
  await expect(message.locator('[data-work-link]')).toHaveCount(2)
  await expect(message.locator('[data-work-code]')).toHaveCount(2)
  await message.getByRole('button', { name: 'SF-43', exact: true }).last().click()
  await expect(page.getByText('https://example.com/', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.screenshot({ path: info.outputPath('inline.png') })
  await message.locator('[data-work-code="SF-42"]').click()
  await expect(page.locator('.inspector')).toContainText('Check guest capacity')
  await page.getByTitle('Close session').click()
  await page.setViewportSize({ width: 320, height: 740 })
  await field.click()
  await page.keyboard.insertText('session:')
  await expect(options).toBeVisible()
  const send = page.locator('.team-auto-send')
  await expect(send.locator('span')).toBeVisible()
  await expect(send).toHaveText(/^Send to .+/)
  expect(
    await page.locator('.team-write').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1)
  await page.screenshot({ path: info.outputPath('mobile.png') })
  expect(await options.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await options.getByRole('option', { name: /Check guest/ }).tap()
  await expect(field.locator('[data-item=work]')).toHaveText('SF-42')
})
