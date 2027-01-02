import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
test.use({ withArtifact: true })

test('a goal thread follows the current cycle and links to its exact Builder session', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.getByTitle('Goals', { exact: true }).click()
  await page.getByRole('button', { name: 'New goal' }).click()
  await page.getByLabel('Goal title').fill('Verify cart boundaries with handoff')
  await page.getByLabel('Desired result').fill('Enforce criterion retries')
  await page.getByLabel('Success criteria').fill('Price is correct\nEmpty cart works')
  await page.getByRole('button', { name: 'Start goal' }).click()
  await expect(page.getByText('Automatically approved locally', { exact: true })).toBeVisible({
    timeout: 32000,
  })
  await page.getByTitle('Team', { exact: true }).click()
  await page.locator('aside').getByText('goals', { exact: true }).click()
  await page
    .getByRole('button', { name: /10 replies/ })
    .first()
    .click()
  await expect(page.locator('.channel-summary')).toContainText('10 replies')
  const panel = page.getByRole('region', { name: 'Delivery progress' })
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Cycle 2 · No maximum')
  await expect(panel).toContainText('3/3 Tester checks')
  await expect(panel).toContainText('2/2 met')
  await expect(panel).toContainText('Approved')
  await expect(panel.locator('.thread-stage')).toHaveCount(5)
  const handoff = page
    .locator('article.team-message')
    .filter({ hasText: 'I fixed empty carts and attached the updated example.' })
  await expect(handoff).toHaveCount(1)
  await handoff.getByRole('button', { name: /2 artifacts/ }).click()
  await expect(handoff).toContainText('Example image')
  await expect(handoff.getByRole('button', { name: /Transcript SF-/ })).toHaveCount(1)
  await expect(
    page
      .locator('article.team-message')
      .filter({ hasText: /From .*Verify cart boundaries with handoff/ }),
  ).toHaveCount(10)
  const checks = panel.getByRole('button', { name: /Acceptance/ })
  await checks.click()
  await expect(panel.getByText('Price is correct', { exact: false })).toBeHidden()
  await checks.click()
  await expect(panel.getByText('Price is correct', { exact: false })).toBeVisible()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/thread-progress.png' })
  const field = page.getByLabel('Team message', { exact: true })
  const send = page.getByRole('button', { name: 'Send to Builder', exact: true })
  const question = 'What changed for empty carts?'
  const requests: {
    access: string
    prompt: string
    session: { profileId: string; handoff: { limit: number } }
  }[] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/start', async (route) => {
    requests.push(route.request().postDataJSON())
    await gate
    await route.continue()
  })
  await handoff.hover()
  await handoff.getByTitle('Reply to this message').click()
  await field.fill(question)
  await expect(send).toBeVisible()
  await expect(page.getByText('Read-only reply · No change to the goal')).toBeVisible()
  await field.press('Enter')
  try {
    await expect(page.getByRole('status', { name: 'Waiting for Builder' })).toBeVisible()
    await expect.poll(() => requests.length).toBe(1)
    expect(requests[0]).toMatchObject({
      access: 'read-only',
      session: { profileId: 'build', handoff: { limit: 1 } },
    })
    expect(requests[0].prompt).toContain(question)
    expect(requests[0].prompt).toContain('I fixed empty carts and attached the updated example.')
    expect(requests[0].prompt).toContain('"replyTarget":true')
  } finally {
    release()
  }
  const answer = page.locator('[data-chat-receipt^="discussion-"]')
  await expect(answer).toHaveCount(1, { timeout: 12000 })
  const log = page.locator('.team-conversation [role="log"] > div').first()
  const gap = () => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)
  await expect.poll(gap).toBeLessThanOrEqual(2)
  await page.setViewportSize({ width: 1440, height: 760 })
  await expect.poll(gap).toBeLessThanOrEqual(2)
  await log.evaluate((el) => {
    el.scrollTop = 0
  })
  await expect(page.getByTitle('Latest message')).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect.poll(gap).toBeGreaterThan(100)
  await page.getByTitle('Latest message').click()
  await expect.poll(gap).toBeLessThanOrEqual(2)
  await expect(panel).toContainText('Approved')
  await field.fill('A local update')
  await expect(send).toHaveCount(0)
  await field.fill('')
  await answer.hover()
  await answer.getByTitle('Reply to this message').click()
  await field.fill('Can you clarify?')
  await expect(send).toBeVisible()
  await page.getByRole('button', { name: 'Post only', exact: true }).click()
  await expect(field).toHaveText('')
  expect(requests).toHaveLength(1)
  const builder = panel.getByRole('button', { name: /Builder .*SF-/ })
  const code = (await builder.getAttribute('aria-label'))!.split(' · ').at(-1)!
  await builder.click()
  await expect(page.locator('.inspector')).toContainText(code)
})
