import { openView } from './fixtures/openView'
import type { Goal } from '../shared/loops'
import { sessionCode } from '../shared/sessionCode'
import { expect, test, type Page } from '@playwright/test'
import { initialTasks } from '../src/tasks/data'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const go = (p: Page, name: string) => p.getByTitle(name, { exact: true }).click()
// Names are generated per project. Identify the exact assigned jobs, then
// require the UI to show the corresponding person, session and cycle.
async function stepsFor(page: Page, title: string) {
  const response = await page.request.post('/api/goals', {
    headers: { Origin: new URL(page.url()).origin, 'X-Factory': '1' },
    data: { action: 'list' },
  })
  expect(response.ok()).toBeTruthy()
  const goals: Goal[] = await response.json()
  const goal = goals.find((g) => g.title === title)
  if (!goal) throw Error('Missing goal ' + title)
  return goal.steps
}

test.beforeEach(async ({ page, baseURL }) => {
  const response = await page.request.post('/api/state', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: { key: 'tasks', value: initialTasks },
  })
  expect(response.ok()).toBeTruthy()
  await page.addInitScript(() => localStorage.setItem('factory.skipWelcome', '1'))
  await page.goto('/')
  await openView(page, 'Factory floor')
  await page.locator('.floor.ready').waitFor({ timeout: 20000 })
})
test('six station hit targets remain clear with activity visible', async ({ page }) => {
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await page.waitForTimeout(550)
    const labels = page.locator('.floor-labels [data-zone]')
    await expect(labels).toHaveCount(6)
    await expect(page.locator('.speech')).toBeVisible()
    const hidden = await labels.evaluateAll((els) =>
      els
        .filter((el) => {
          const b = el.getBoundingClientRect()
          return !el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
        })
        .map((el) => el.textContent),
    )
    expect(hidden).toEqual([])
  }
})
test('an exhausted reviewer cannot be approved from the session inspector', async ({ page }) => {
  await go(page, 'Goals')
  await button(page, 'New goal').click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Unverified delivery')
  await page.getByLabel('Desired result').fill('Test an unsuccessful attempt.')
  await page.getByLabel('Success criteria').fill('Check all variants')
  await page.getByRole('combobox', { name: 'Maximum cycles' }).click()
  await page.getByRole('option', { name: '1', exact: true }).click()
  await button(page, 'Start goal').click()
  await expect(page.getByText('exhausted', { exact: true })).toBeVisible({ timeout: 16000 })
  await go(page, 'Sessions')
  const reviewer = (await stepsFor(page, 'Unverified delivery')).at(-1)!
  expect(reviewer.role).toBe('Reviewer')
  const row = page.locator('.row').filter({ hasText: sessionCode(reviewer.id) })
  await expect(row).toContainText((reviewer.agent || reviewer.role) + ' · Unverified delivery')
  await row.getByRole('button', { name: /Unverified delivery/ }).click()
  await page.getByRole('tab', { name: 'Review' }).click()
  await expect(page.locator('.decision')).toContainText(/did not pass/)
  await page.locator('.delivery').getByText('Check all variants', { exact: true }).click()
  await page.getByLabel('Evidence', { exact: true }).fill('Manual sign-off attempt')
  await expect(button(page, 'Approve delivery')).toBeDisabled()
})
test('final review shows both Builder revisions and requires thread resolution', async ({
  page,
}) => {
  await go(page, 'Goals')
  await button(page, 'New goal').click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Audit patch lineage')
  await page.getByLabel('Desired result').fill('Show changed files across attempts')
  await page.getByLabel('Success criteria').fill('Show revisions')
  await button(page, 'Start goal').click()
  await button(page, 'Review delivery').click({ timeout: 19000 })
  await page.getByRole('tab', { name: /Changes/ }).click()
  const builders = (await stepsFor(page, 'Audit patch lineage')).filter((s) => s.role === 'Builder')
  expect(builders.map((s) => s.cycle)).toEqual([1, 2])
  for (const builder of builders) {
    await expect(page.locator('.change-reader')).toContainText(
      sessionCode(builder.id) +
        ' · ' +
        (builder.agent || builder.role) +
        ' · Cycle ' +
        builder.cycle,
    )
  }
  await button(page, 'Comment').last().click()
  await page.getByLabel('Review comment', { exact: true }).fill('Check the upper bound')
  await button(page, 'Save comment').click()
  await page.getByRole('tab', { name: 'Review' }).click()
  await page.locator('.delivery').getByText('Show revisions', { exact: true }).click()
  await page.getByRole('button', { name: /Use results/ }).click()
  await expect(page.getByLabel('Evidence', { exact: true })).toHaveValue(/pnpm test/)
  await expect(button(page, 'Approve delivery')).toBeDisabled()
  await button(page, 'Resolve').click()
  await expect(button(page, 'Approve delivery')).toBeEnabled()
})
