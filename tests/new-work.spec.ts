import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'

test.use({ withArtifact: true })

test('a finished session opens an editable read-only goal without dispatching more work', async ({
  page,
}) => {
  let starts = 0
  page.on('request', (r) => {
    if (
      r.url().endsWith('/api/start') ||
      (r.url().endsWith('/api/goals') && r.postDataJSON()?.action === 'start')
    )
      starts++
  })
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Carry fixture answer')
  await page.getByLabel('Instructions', { exact: true }).fill('Check refund rounding')
  await page.getByText('Run with Codex', { exact: true }).click()
  await expect(page.locator('.inspector')).toContainText('Completed')
  await page.getByLabel('Session actions').click()
  await page.getByText('Plan goal from session').click()
  await expect(page.getByLabel('Goal title')).toHaveValue('Carry fixture answer')
  await expect(page.getByLabel('Desired result')).toHaveValue('Check refund rounding')
  await expect(page.getByRole('switch', { name: /Allow Builder/ })).not.toBeChecked()
  await page.getByLabel('Success criteria').fill('Refunds round correctly')
  for (const key of ['Control+n', 'Control+k', 'Control+Shift+g']) await page.keyboard.press(key)
  await expect(page.getByLabel('Success criteria')).toHaveValue('Refunds round correctly')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/from-session.png' })
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByLabel('Goal title')).toHaveCount(0)
  await expect(page.locator('.inspector')).toContainText('Completed')
  await page.reload()
  await page.getByTitle('Goals', { exact: true }).click()
  await page.getByRole('button', { name: 'Goal drafts', exact: true }).click()
  await page.getByRole('button', { name: 'Edit Carry fixture answer', exact: true }).click()
  await expect(page.getByLabel('Success criteria')).toHaveValue('Refunds round correctly')
  await expect(page.getByRole('switch', { name: /Allow Builder/ })).not.toBeChecked()
  expect(starts).toBe(1)
})

test('toolbar, shortcut and search can start a team delivery', async ({ page }) => {
  await page.goto('/')
  const newGoal = page.getByRole('button', { name: 'New goal', exact: true })
  await expect(newGoal).toBeVisible()
  for (const width of [1100, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(newGoal).toBeInViewport({ ratio: 1 })
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/toolbar-' + width + '.png' })
  }
  await page.keyboard.press('Control+Shift+g')
  await expect(page.getByLabel('Goal title')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('Goal title')).toHaveCount(0)
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Search sessions and pages…').fill('New goal')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Goal title')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('Goal title')).toHaveCount(0)
  await newGoal.click()
  await page.getByLabel('Goal title').fill('Verify cart boundaries with handoff')
  await page.getByLabel('Desired result').fill('Enforce criterion retries')
  await page.getByLabel('Success criteria').fill('Price is correct\nEmpty cart works')
  const request = page.waitForRequest(
    (r) => r.url().endsWith('/api/goals') && r.postDataJSON()?.action === 'start',
  )
  await page.getByRole('button', { name: 'Start goal' }).click()
  expect((await request).postDataJSON().input).toMatchObject({
    write: false,
    factoryFlow: 'automatic-v1',
    budget: null,
  })
  await expect(page.getByText('Automatically approved locally', { exact: true })).toBeVisible({
    timeout: 32000,
  })
})
