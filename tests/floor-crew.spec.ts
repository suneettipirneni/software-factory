import { openView } from './fixtures/openView'
import { expect } from '@playwright/test'
import { test } from './fixtures/fullRoster'

test('the agent desk filters a full project team and opens a private draft without starting work', async ({
  page,
}, info) => {
  const starts: string[] = []
  page.on('pageerror', (error) => {
    throw error
  })
  page.on('console', (message) => {
    if (message.type() === 'error') throw Error(message.text())
  })
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.url())
  })
  await page.goto('/')
  await openView(page, 'Factory floor')
  const desk = page.getByRole('region', { name: 'Agent desk' })
  const roster = desk.locator('.crew-roster')
  const search = desk.getByRole('searchbox')
  const people = roster.getByRole('button')
  await expect.poll(() => people.count()).toBeGreaterThanOrEqual(20)
  await expect(page.locator('.floor.ready')).toBeVisible({ timeout: 18000 })
  await page.screenshot({ path: info.outputPath('departments.png') })
  const prev = desk.getByRole('button', { name: 'Previous people' })
  await expect(prev).toBeDisabled()
  await desk.getByRole('button', { name: 'Next people' }).click()
  await expect(prev).toBeEnabled()
  await prev.click()
  await expect(prev).toBeDisabled()
  await desk
    .getByRole('group', { name: 'Departments' })
    .getByRole('button', { name: /Engineering/ })
    .click()
  await expect(roster.getByText('Backend engineer')).toBeVisible()
  await expect(roster.getByText('Product manager')).toHaveCount(0)
  await search.fill('Missing specialty')
  await expect(roster.getByRole('status')).toHaveText('No matching people')
  await search.fill('Node.js')
  const developer = people.filter({ hasText: 'Backend engineer' })
  const name = await developer.locator('strong').innerText()
  await developer.press('Enter')
  const details = page.locator('.crew-details')
  await expect(details).toContainText('Node.js')
  await expect(developer).toHaveAttribute('aria-pressed', 'true')
  await expect(search).toHaveValue('')
  await expect(prev).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('person.png') })
  await page.keyboard.press('Escape')
  await expect(details).toHaveCount(0)
  await expect(page.locator('.floor')).toHaveAttribute('data-department', 'Building')
  await page.keyboard.press('Escape')
  await expect(page.locator('.floor')).not.toHaveAttribute('data-department', 'Building')
  await expect.poll(() => people.count()).toBeGreaterThanOrEqual(20)
  await developer.click()
  await page.setViewportSize({ width: 320, height: 740 })
  const zone = desk.getByRole('combobox', { name: 'Department' })
  await expect(zone).toHaveValue('Building')
  await zone.selectOption('Testing')
  await expect(details).toHaveCount(0)
  await expect(roster.getByText('Browser tester')).toBeVisible()
  await zone.selectOption('')
  await search.fill(name)
  await developer.click()
  await expect(details.getByRole('button', { name: 'Message ' + name })).toBeVisible()
  expect(await roster.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
    1,
  )
  await page.screenshot({ path: info.outputPath('person-mobile.png') })
  await details.getByRole('button', { name: 'Message ' + name }).click()
  await expect(page.getByLabel('Team message', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Message ' + name, exact: true })).toBeVisible()
  expect(starts).toEqual([])
})
