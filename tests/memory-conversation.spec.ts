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
