import { openView } from './fixtures/openView'
import { expect, test } from '@playwright/test'

test('similarly named checkouts stay distinguishable in the picker and after filtering', async ({
  page,
}) => {
  const root = '/private/workspaces/organizations/development/projects/'
  const choices = ['east', 'west'].map((owner) => ({
    id: owner,
    path: root + owner + '/apps/ledger',
    name: 'ledger',
    main: true,
    branch: 'main',
    head: 'fe379c0f',
    root: owner === 'east',
  }))
  await page.route('**/api/projects', (route) =>
    route.fulfill({ json: { selected: 'east', choices } }),
  )
  await page.goto('/')
  await page.getByTitle('Projects & worktrees', { exact: true }).click()
  const list = page.locator('.checkout-list')
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 844 })
    for (const choice of choices) {
      const item = list.getByRole('button', { name: new RegExp(choice.path) })
      await expect(item).toHaveAttribute('title', choice.path)
      await expect(item.locator('bdi')).toHaveText('…/' + choice.id + '/apps/ledger')
      await expect(item.locator('bdi')).toBeInViewport({ ratio: 1 })
    }
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
  await page.getByLabel('Filter checkouts').fill('west')
  await expect(list.locator('bdi')).toHaveText('…/west/apps/ledger')
})

test('the compact agent toolbar aligns actions and fields on a common centerline', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await openView(page, 'Agents')
  const toolbar = page.locator('.resource-page [data-slot="workspace-toolbar"]')
  await expect(toolbar.getByLabel('Search agents')).toBeVisible()
  const controls = await toolbar.locator('button:visible, input:visible').evaluateAll((items) =>
    items.map((item) => {
      const rect = item.getBoundingClientRect()
      return { center: rect.top + rect.height / 2, height: rect.height }
    }),
  )
  expect(controls.length).toBeGreaterThanOrEqual(4)
  for (const control of controls) {
    expect(Math.abs(control.center - controls[0].center)).toBeLessThanOrEqual(1)
    expect(Math.abs(control.height - controls[0].height)).toBeLessThanOrEqual(1)
  }
})

test('a disconnected session keeps controls visible and resumes without duplicate output', async ({
  page,
}) => {
  let offline = true
  await page.route('**/api/events', (route) =>
    offline ? route.fulfill({ status: 503, json: { error: 'Offline' } }) : route.continue(),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'New session', exact: true }).click()
  await page.getByRole('tab', { name: 'Codex', exact: true }).click()
  await page.getByLabel('Session title', { exact: true }).fill('Check event recovery')
  await page.getByRole('button', { name: 'Run with Codex', exact: true }).click()
  const log = page.locator('.inspector .log')
  const warning = log.getByRole('status').filter({ hasText: 'Connection interrupted' })
  await expect(warning).toContainText('Reconnecting to Codex', { timeout: 15000 })
  await page.setViewportSize({ width: 320, height: 825 })
  await expect(page.getByTitle('Close session', { exact: true })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(warning).toBeInViewport()
  const header = page.locator('.inspector [data-slot="sheet-header"]')
  await expect(header).toContainText(/SF-\d+/)
  await expect
    .poll(() => header.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1)
  if (process.env.FACTORY_EVIDENCE)
    await header.screenshot({ path: process.env.FACTORY_EVIDENCE + '/disconnected-header.png' })
  offline = false
  await expect(log).toContainText('Factory ready', { timeout: 20000 })
  await expect(warning).toHaveCount(0)
  await expect(log.getByText('Factory ready', { exact: true })).toHaveCount(1)
})
