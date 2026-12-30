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
  await reopened.reload()
  await reopened.getByTitle('Sessions', { exact: true }).click()
  await reopened.getByText(title, { exact: true }).first().click()
  await reopened.getByTitle('Session actions').click()
  await reopened.getByText('Open team thread', { exact: true }).click()
  const replies = reopened.locator('[data-message-id^="session-result-"]')
  await expect(replies).toHaveCount(2)
  await expect(replies.first()).toContainText('Factory ready')
  await expect(replies.last()).toContainText('Factory resumed')
  const anchor = reopened.locator('.team-message').first()
  await expect(anchor).toContainText(title)
  await expect(anchor).not.toContainText('Factory resumed')
  await expect(reopened.locator('.team-timeline')).not.toContainText('Check again')
  if (process.env.FACTORY_EVIDENCE)
    await reopened.screenshot({ path: process.env.FACTORY_EVIDENCE + '/standalone-history.png' })
  const focused = log.locator('.turn:focus')
  const jump = async (index: number, expected: string) => {
    await replies
      .nth(index)
      .getByRole('button', { name: /^Transcript SF-/ })
      .click()
    await expect(focused).toContainText(expected)
    await expect(focused).toBeInViewport()
  }
  await jump(0, 'Factory ready')
  await reopened.getByRole('tab', { name: 'Commands', exact: true }).click()
  await jump(1, 'Factory resumed')
  await jump(0, 'Factory ready')
  expect(launches).toHaveLength(2)
})
