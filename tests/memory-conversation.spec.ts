import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'

test.use({ legacyAgents: true })

test('choose a real note, correct it and manage personal memory from a direct message', async ({
  page,
}) => {
  const starts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.url())
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  const panel = page.getByRole('region', { name: 'Team memory' })
  async function send(text: string, receipt: string) {
    await field.fill(text)
    await field.press('Enter')
    await expect(page.getByText(receipt, { exact: true }).first()).toBeVisible()
    await expect(field).toHaveText('')
  }
  await send('I prefer dark panels', 'Remembered across projects')
  await send('In this project, I prefer dark panels', 'Remembered in this project')
  await field.fill('Change my preference from dark panels to soft colors')
  await expect(panel).toContainText('Which note')
  await field.press('Enter')
  await expect(field).toHaveText(/Change/)
  await panel.getByRole('button', { name: /This project/ }).click()
  await expect(panel).toContainText('Update preference')
  await field.press('Enter')
  await expect(page.getByText('Memory updated', { exact: true })).toBeVisible()
  await page.getByTitle('Message Builder', { exact: true }).click()
  await send('Forget that I prefer dark panels', 'Memory removed')
  await field.fill('Show my preferences')
  await field.press('Enter')
  await expect(field).toHaveText('')
  await expect(panel).toContainText('soft colors')
  await expect(panel).not.toContainText('dark panels')
  await panel.getByLabel('Dismiss saved notes').click()
  await expect(panel).toHaveCount(0)
  expect(starts).toHaveLength(0)
})
test('the same instruction reaches the live transcript and the memory store', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Test live steer ' + crypto.randomUUID().slice(0, 6))
  await page.getByText('Run with Codex', { exact: true }).click()
  const message = page.getByLabel('Message', { exact: true })
  const steer = page.getByRole('button', { name: 'Steer', exact: true })
  const log = page.locator('.inspector .log')
  await expect(log).toContainText('Checking the existing implementation.')
  async function guide(text: string, status = 'updated') {
    await message.fill(text)
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: status === 'updated' ? /Steer and (remember|update)/ : /Steer only/ }),
    ).toBeVisible()
    const accepted = page.waitForResponse((r) => r.url().endsWith('/api/steer'))
    await steer.click()
    const result = await (await accepted).json()
    expect(result).toMatchObject({ status: 'accepted', memory: { status } })
    await expect(log).toContainText(text)
    await expect(message).toHaveValue('')
  }
  await guide('I prefer compact tables')
  await guide('Change my preference from compact tables to wider rows')
  await guide('Forget rows', 'unconfirmed')
  await message.fill('Complete now')
  await steer.click()
  await expect(log).toContainText('Finished after steering.')
  await page.getByTitle('Team', { exact: true }).click()
  await page.getByLabel('Team message', { exact: true }).fill('What do you remember?')
  await expect(page.getByRole('region', { name: 'Team memory' })).toContainText('wider rows')
})

test('inline memory receipts open the saved scope after reload and retire forgotten notes', async ({
  page,
}) => {
  await page.goto('/')
  const team = () => page.getByTitle('Team', { exact: true }).click()
  await team()
  const field = page.getByLabel('Team message', { exact: true })
  for (const [body, receipt] of [
    ['I prefer keyboard shortcuts', 'Remembered across projects'],
    ['In this project, I prefer larger targets', 'Remembered in this project'],
  ]) {
    await field.fill(body)
    await field.press('Enter')
    await expect(page.getByRole('button', { name: receipt })).toBeVisible()
  }
  await page.reload()
  await team()
  await page.getByRole('button', { name: 'Remembered across projects' }).click()
  const global = page.getByRole('region', { name: 'Global memory' })
  await expect(global).toContainText('keyboard shortcuts')
  await expect(
    global.locator('[data-memory-note]').filter({ hasText: 'keyboard shortcuts' }),
  ).toBeFocused()
  await expect(global).not.toContainText('larger targets')
  await global.getByRole('button', { name: 'Forget keyboard shortcuts' }).click()
  await expect(global).not.toContainText('keyboard shortcuts')
  await team()
  await expect(page.getByRole('button', { name: 'Remembered across projects' })).toHaveCount(0)
  await expect(page.getByText('Memory changed or removed')).toBeVisible()
  await page.getByRole('button', { name: 'Team memory', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Project memory' })).toContainText('larger targets')
})

test('a rejected memory write stays unconfirmed on the message', async ({ page }) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page.route('**/api/production', (route) =>
    route.request().postDataJSON().action.type === 'remember'
      ? route.fulfill({ status: 409, json: { error: 'Refresh first' } })
      : route.continue(),
  )
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('I prefer compact lists')
  await field.press('Enter')
  await expect(page.getByRole('button', { name: /Memory update unconfirmed/ })).toBeVisible()
  await expect(page.getByText('Remembered across projects')).toHaveCount(0)
})

test('a real catalog write leaves an agent skill receipt in the discussion', async ({ page }) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page.getByTitle('Message Builder', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('Use the fixture browser skill for bookings')
  await field.press('Enter')
  await expect(page.getByText('I can check the booking flow in a browser.')).toBeVisible()
  await page
    .getByRole('button', { name: 'Installed Playwright · Project skill' })
    .click({ timeout: 5000 })
  const screen = page.getByRole('region', { name: 'Project memory' })
  await expect(screen).toContainText('Self-installed')
  await expect(screen).toContainText('Playwright')
})

test('checking global memory preserves the local feedback draft', async ({ page }) => {
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('This feels too crowded')
  await field.press('Enter')
  await button('Remembered in this project').click()
  await button('Edit feedback This feels too crowded').click()
  const correction = page.getByLabel('Correct feedback')
  await correction.fill('Keep the footer compact.')
  await button('Global memory').click()
  await expect(correction).not.toBeVisible()
  await button('Project memory').click()
  await expect(correction).toHaveValue('Keep the footer compact.')
  await button('Save feedback').click()
  await expect(page.getByText('Keep the footer compact.')).toBeVisible()
})

test('independent lessons can be corrected and forgotten across reloads', async ({
  page,
  baseURL,
}) => {
  const { saveLesson } = await import('../server/production/learning')
  const info = await page.request.post('/api/info', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: {},
  })
  const { cwd } = await info.json()
  expect(process.env.FACTORY_DB).toBe(':memory:')
  const original = {
    scope: 'project' as const,
    trigger: 'offline barcode replay after reconnect',
    failure: 'a repeated scan duplicates the inventory adjustment',
    check: 'verify each barcode scan changes inventory once',
  }
  saveLesson(cwd, { kind: 'session', source: 'observed' }, original)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const open = async () => {
    await page.goto('/')
    await page.getByTitle('Team', { exact: true }).click()
    await button('Team memory').click()
  }
  await open()
  const lessons = page.getByRole('region', { name: 'Lessons from independent review' })
  await expect(lessons).toContainText('Verify each barcode scan changes inventory once.')
  await button('Correct lesson').click()
  const correction = page.getByRole('textbox', { name: 'Check for next time' })
  const draft = 'Verify inventory after replay and restart.'
  await correction.fill(draft)
  await button('Global memory').click()
  await expect(lessons).toHaveCount(0)
  await button('Project memory').click()
  await expect(correction).toHaveValue(draft)
  await button('Save check').click()
  await expect(lessons).toContainText('Edited by you')
  await open()
  await expect(lessons).toContainText(draft)
  await button('Global memory').click()
  await expect(lessons).toHaveCount(0)
  await button('Project memory').click()
  await button('Forget lesson').click()
  await expect(lessons).toHaveCount(0)
  saveLesson(cwd, { kind: 'session', source: 'observed' }, original)
  await open()
  await expect(page.getByRole('region', { name: 'Project memory' })).toBeVisible()
  await expect(lessons).toHaveCount(0)
})
