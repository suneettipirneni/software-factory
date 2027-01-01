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
  const actions = page.getByLabel('Session actions')
  await actions.focus()
  await page.keyboard.press('Control+k')
  await expect(page.getByPlaceholder('Search sessions and pages…')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(actions).toBeFocused()
  await expect(page.locator('.inspector')).toContainText('Completed')
  await actions.click()
  await page.getByText('Plan goal from session').click()
  const origin = await page.getByText(/^From SF-/).innerText()
  await expect(page.getByLabel('Goal title')).toHaveValue('Carry fixture answer')
  await expect(page.getByLabel('Desired result')).toHaveValue('Check refund rounding')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await expect(page.getByRole('switch', { name: /Allow Builder/ })).not.toBeChecked()
  await page.getByLabel('Success criteria').fill('Refunds round correctly')
  for (const key of ['Control+n', 'Control+k', 'Control+Shift+g']) await page.keyboard.press(key)
  await expect(page.getByLabel('Success criteria')).toHaveValue('Refunds round correctly')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/from-session.png' })
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByLabel('Goal title')).toHaveCount(0)
  await expect(page.locator('.inspector')).toContainText('Completed')
  async function reopenDraft() {
    await page.reload()
    await page.getByTitle('Goals', { exact: true }).click()
    await page.getByRole('button', { name: 'Goal drafts', exact: true }).click()
    await page.getByRole('button', { name: 'Edit Carry fixture answer', exact: true }).click()
    await expect(page.getByLabel('Goal title')).toHaveValue('Carry fixture answer')
  }
  await reopenDraft()
  await expect(page.getByText(origin, { exact: true })).toBeVisible()
  await expect(page.getByLabel('Success criteria')).toHaveValue('Refunds round correctly')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await expect(page.getByRole('switch', { name: /Allow Builder/ })).not.toBeChecked()
  // A copied label from another project must not claim this draft's origin.
  let changed = false
  await page.route('**/api/goal-drafts', async (route) => {
    if (route.request().postDataJSON()?.action !== 'list') return route.continue()
    const response = await route.fetch()
    const rows = await response.json()
    for (const row of rows) {
      if (row.input.sessionLabel) {
        row.input.sessionLabel.repo += '-other'
        changed = true
      }
    }
    await route.fulfill({ response, json: rows })
  })
  await reopenDraft()
  expect(changed).toBe(true)
  await expect(page.getByText(/^From SF-/)).toHaveCount(0)
  expect(starts).toBe(1)
})

test('toolbar, shortcut and search can start a team delivery', async ({ page }) => {
  await page.goto('/')
  const newGoal = page.getByRole('button', { name: 'New goal', exact: true })
  await expect(newGoal).toBeVisible()
  for (const width of [1100, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(newGoal).toBeInViewport({ ratio: 1 })
    const search = page.getByTitle('Search workspace', { exact: true })
    for (const chooseGoal of [false, true]) {
      await search.click()
      const input = page.getByPlaceholder('Search sessions and pages…')
      await expect(input).toBeFocused()
      if (chooseGoal) {
        await input.fill('New goal')
        await page.keyboard.press('Enter')
        await expect(page.getByLabel('Goal title')).toBeFocused()
      }
      await page.keyboard.press('Escape')
      await expect(search).toBeFocused()
    }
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

test('a dismissed search cannot reclaim focus from a new control', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const temporary = document.createElement('button')
    temporary.id = 'temporary-search-opener'
    document.body.append(temporary)
    temporary.focus()
  })
  await page.keyboard.press('Control+k')
  const input = page.getByPlaceholder('Search sessions and pages…')
  await expect(input).toBeFocused()
  await page.locator('#temporary-search-opener').evaluate((node) => node.remove())
  await page.keyboard.press('Escape')
  await expect(input).toHaveCount(0)
  const goal = page.getByRole('button', { name: 'New goal', exact: true })
  await goal.focus()
  await expect(goal).toBeFocused()
  await page.keyboard.press('Control+k')
  await expect(input).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(goal).toBeFocused()
})

test('closing Search respects focus claimed by another connected control', async ({ page }) => {
  await page.goto('/')
  const search = page.getByTitle('Search workspace', { exact: true })
  const goal = page.getByRole('button', { name: 'New goal', exact: true })
  await search.click()
  const input = page.getByPlaceholder('Search sessions and pages…')
  await expect(input).toBeFocused()
  // Claim focus at unmount, before Search's own restoration observer runs.
  await page
    .getByRole('button', { name: 'New goal', exact: true, includeHidden: true })
    .evaluate((button) => {
      const dialog = document.activeElement!.closest('[role="dialog"]')!
      const observer = new MutationObserver(() => {
        if (dialog.isConnected) return
        observer.disconnect()
        button.focus()
      })
      observer.observe(document.body, { childList: true })
    })
  await page.keyboard.press('Escape')
  await expect(input).toHaveCount(0)
  await expect(search).toBeAttached()
  await expect(goal).toBeFocused()
})
