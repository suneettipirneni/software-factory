import { expect, test } from '@playwright/test'

test('closing the sender before launch acknowledgement keeps the original session and allows a follow-up', async ({
  page,
  context,
}) => {
  const title = 'Recover admission ' + crypto.randomUUID().slice(0, 8)
  const launches: string[] = []
  context.on('request', (r) => {
    if (r.url().endsWith('/api/start')) launches.push(r.postDataJSON().requestId)
  })
  let admit!: (id: string) => void
  let fail!: (reason: unknown) => void
  const accepted = new Promise<string>((resolve, reject) => {
    admit = resolve
    fail = reject
  })
  // The backend accepts the request. Never deliver its response to React.
  await page.route('**/api/start', async (route) => {
    try {
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      admit((await response.json()).id)
    } catch (error) {
      fail(error)
    }
  })
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill(title)
  await page.getByText('Run with Codex', { exact: true }).click()
  const job = await accepted
  await page.close()
  const reopened = await context.newPage()
  const state = reopened.waitForResponse(
    (r) => r.url().endsWith('/api/state') && !r.request().postDataJSON().key,
  )
  await reopened.goto('/')
  const rows = (await (await state).json()).tasks
  expect(rows.filter((r: { job?: string }) => r.job === job)).toHaveLength(1)
  await reopened.getByTitle('Sessions', { exact: true }).click()
  await reopened.getByText(title, { exact: true }).first().click()
  const log = reopened.locator('.inspector .log')
  await expect(log).toContainText('Factory ready', { timeout: 12000 })
  expect(launches).toEqual([job])
  await reopened.getByLabel('Message', { exact: true }).fill('Check again')
  await reopened.getByLabel('Send to Codex').click()
  await expect(log).toContainText('Factory resumed')
  await expect(log.getByText('Factory ready', { exact: true })).toHaveCount(1)
  expect(launches).toHaveLength(2)
})
