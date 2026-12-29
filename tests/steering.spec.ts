import { test, expect } from '@playwright/test'
import { join } from 'node:path'
test('steer an active turn, recover its receipt on reload, finish the same job', async ({
  page,
}) => {
  const title = 'Test live steer ' + crypto.randomUUID().slice(0, 6)
  let jobs = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) jobs++
  })
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill(title)
  await page.getByText('Run with Codex', { exact: true }).click()
  const message = page.getByLabel('Message', { exact: true })
  const steer = page.getByRole('button', { name: 'Steer', exact: true })
  const log = page.locator('.inspector .log')
  await expect(log).toContainText('Checking the existing implementation.')
  await message.fill('Rejected')
  await steer.click()
  await expect(page.getByText(/Codex rejected this instruction/)).toBeVisible()
  await expect(message).toHaveValue('Rejected')
  await expect(log).not.toContainText('Rejected')
  const instruction = 'Verify that refunds do not exceed the original payment.'
  await message.fill(instruction)
  await page.route(
    '**/api/steer',
    async (route) => {
      const res = await route.fetch()
      expect(res.status()).toBe(200)
      await route.abort()
    },
    { times: 1 },
  )
  await steer.click()
  await expect(log).toContainText(instruction)
  await expect(message).toHaveValue('')
  await expect(page.getByText(/Codex rejected this instruction/)).toHaveCount(0, { timeout: 2200 })
  await page.reload()
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByText(title, { exact: true }).first().click()
  await expect(log.getByText('Steered by you')).toHaveCount(1)
  await expect(log).toContainText(instruction)
  const draft = 'Check rounding for partial refunds.'
  await message.fill(draft)
  let firstKey = ''
  await page.route(
    '**/api/steer',
    async (route) => {
      firstKey = route.request().postDataJSON().requestId
      await route.fulfill({ status: 202, json: { status: 'pending', requestId: firstKey } })
    },
    { times: 1 },
  )
  await steer.click()
  await expect(message).toHaveValue(draft)
  await expect(
    page.getByText('Delivery uncertain. Check the transcript before retrying.').first(),
  ).toBeVisible()
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/api/steer',
    async (route) => {
      expect(route.request().postDataJSON().requestId).toBe(firstKey)
      await hold
      await route.continue()
    },
    { times: 1 },
  )
  await steer.click()
  await message.fill('Complete now')
  release()
  await expect(log).toContainText(draft)
  await expect(message).toHaveValue('Complete now')
  await steer.click()
  await expect(log).toContainText('Finished after steering.')
  await expect(log.getByText('Steered by you')).toHaveCount(3)
  await expect(page.getByLabel('Send to Codex')).toBeDisabled()
  expect(jobs).toBe(1)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'steer-replay.png') })
})
