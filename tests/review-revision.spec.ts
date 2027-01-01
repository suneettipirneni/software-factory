import { test } from './fixtures/workspace'
import { expect, type Page } from '@playwright/test'

test('human feedback goes back to Builder, Tester and Reviewer once after a lost response', async ({
  page,
}) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const feedback = 'Also check a mixed cart with an expired discount.'
  await page.goto('/')
  await page.getByTitle('Goals', { exact: true }).click()
  await click('New goal')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Enforce criterion retries')
  await page.getByLabel('Desired result').fill('Implement cart pricing')
  await page.getByLabel('Success criteria').fill('Price exact\nEmpty cart supported')
  await page.getByLabel('Maximum cycles').click()
  await page.getByRole('option', { name: '3', exact: true }).click()
  await click('Start goal')
  await expect(page.getByLabel('Acceptance evidence')).toContainText('Review · Cycle 2', {
    timeout: 20000,
  })
  await click('Review delivery')
  await page.getByLabel('Review notes', { exact: true }).fill(feedback)
  await click('Request changes')
  await click('Review revision in Goals')
  const panel = page.getByLabel('Revision handoff')
  await expect(panel).toContainText(feedback)
  await expect(panel).toContainText('Read only')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/human-handoff.png' })
  const requests: unknown[] = []
  await page.route('**/api/goals', async (route) => {
    const query = route.request().postDataJSON()
    if (query.action !== 'revise-delivery') return route.continue()
    requests.push(query)
    const response = await route.fetch()
    if (!response.ok()) return route.fulfill({ response })
    await route.abort()
  })
  const reviewed = page.waitForResponse(
    async (r) =>
      r.url().endsWith('/api/goals') &&
      r.ok() &&
      (await r.json())[0]?.cycle === 3 &&
      (await r.json())[0]?.status === 'review',
  )
  await click('Start revision')
  await expect(page.getByLabel('Acceptance evidence')).toContainText('Review · Cycle 3', {
    timeout: 16000,
  })
  const [goal] = await (await reviewed).json()
  await expect(page.getByLabel('Acceptance evidence')).toContainText('3/3 passed')
  expect(goal.steps.at(-1).criteria[2].evidence).toContain('expired discount')
  await page.getByRole('button', { name: /Verify all changes requested/ }).click()
  await expect(page.getByLabel('Acceptance evidence')).toContainText(feedback)
  expect(requests).toHaveLength(1)
  expect(goal.steps).toHaveLength(10)
  for (const step of goal.steps.slice(-3)) expect(step.prompt).toContain(feedback)
  expect(goal.guides).toHaveLength(1)
  expect(goal.steps[7].directionReceipt).toBe(goal.guides[0].receipt)
  expect(goal.steps[8].directionReceipt).toBeUndefined()
  expect(goal.steps[9].directionReceipt).toBeUndefined()
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await page.locator('aside').getByText('goals', { exact: true }).click()
  const message = page.locator('.team-message').filter({ hasText: feedback })
  await expect(message).toHaveCount(1)
  await expect(message).toContainText('Revision after')
  await expect(message).not.toContainText('Changes requested on')
  await expect(message).toContainText('Passed')
  await expect(message).toContainText('In SF-' + goal.steps[7].id + ' brief')
  const history = message.getByRole('button', { name: /Review evidence/ })
  await expect(history).toHaveAttribute('aria-expanded', 'false')
  await history.click()
  await expect(message).toContainText(goal.steps[9].criteria[2].evidence)
  await expect(message).not.toContainText(goal.steps[9].criteria[0].evidence)
  const reviewer = message.getByRole('button', {
    name: 'Open cycle 3 Reviewer SF-' + goal.steps[9].id,
  })
  await page.setViewportSize({ width: 320, height: 800 })
  await expect(page.getByRole('button', { name: /Cycle 3 · 3\/3 checks passed/ })).toBeVisible()
  await expect(page.locator('.team-conversation')).not.toContainText('CHECK 3 PASS')
  await message.evaluate((n) => n.scrollIntoView({ block: 'center' }))
  await expect(reviewer).toBeInViewport()
  await expect.poll(() => message.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThan(2)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/check-evidence-narrow.png' })
  await page.setViewportSize({ width: 1280, height: 860 })
  await reviewer.click()
  await expect(page.locator('.inspector')).toContainText('SF-' + goal.steps[9].id)
})

test('automatic visual review sends feedback straight to the next cycle once after a lost response', async ({
  page,
}) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('/')
  await page.getByTitle('Goals', { exact: true }).click()
  await click('New goal')
  await page.getByLabel('Goal title').fill('Enforce criterion retries')
  await page.getByLabel('Desired result').fill('Implement cart pricing')
  await page.getByLabel('Success criteria').fill('Price exact\nEmpty cart supported')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByLabel('Team pipeline').click()
  await page.getByRole('option', { name: 'Automatic review' }).click()
  await page.getByRole('switch', { name: 'Review visual proof' }).click()
  await page.getByLabel('Maximum cycles').click()
  await page.getByRole('option', { name: '3', exact: true }).click()
  await click('Start goal')
  await page.getByRole('button', { name: 'Review delivery', exact: true }).click({ timeout: 32000 })
  const feedback = 'Also check a mixed cart with an expired discount.'
  await page.getByLabel('Review notes', { exact: true }).fill(feedback)
  const desk = page.locator('.delivery')
  await expect(desk).toContainText('Next cycle · Read only')
  let requests = 0
  await page.route('**/api/goals', async (route) => {
    if (route.request().postDataJSON().action !== 'revise-delivery') return route.continue()
    requests++
    const response = await route.fetch()
    if (!response.ok()) return route.fulfill({ response })
    await route.abort()
  })
  if (process.env.FACTORY_EVIDENCE)
    await desk.screenshot({ path: process.env.FACTORY_EVIDENCE + '/direct-revision.png' })
  const reviewed = page.waitForResponse(
    async (r) =>
      r.url().endsWith('/api/goals') &&
      r.ok() &&
      (await r.json())[0]?.cycle === 3 &&
      (await r.json())[0]?.status === 'review',
  )
  await click('Send to Builder')
  await expect(page.getByLabel('Acceptance evidence')).toContainText('Review · Cycle 3', {
    timeout: 20000,
  })
  const [goal] = await (await reviewed).json()
  expect(requests).toBe(1)
  expect(goal.guides).toHaveLength(1)
  expect(goal.steps.slice(-5).map((s: { role: string }) => s.role)).toEqual([
    'Builder',
    'Tester',
    'Tester',
    'Tester',
    'Reviewer',
  ])
  for (const step of goal.steps.slice(-5)) expect(step.prompt).toContain(feedback)
  await click('Review delivery')
  await expect(desk).toContainText('All 3 checks passed')
  await expect(desk.getByRole('button', { name: 'Approve delivery' })).toBeDisabled()
})

test('a Team draft becomes a verified correction only through Send to Builder', ({ page }) =>
  teamRevision(page, false))
test('Team recovers an undelivered revision without sending the newer draft', ({ page }) =>
  teamRevision(page, true))
async function teamRevision(page: Page, recover: boolean) {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('/')
  await page.getByTitle('Goals', { exact: true }).click()
  await click('New goal')
  await page.getByLabel('Goal title').fill('Enforce criterion retries')
  await page.getByLabel('Desired result').fill('Implement cart pricing from Team')
  await page.getByLabel('Success criteria').fill('Price exact\nEmpty cart supported')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await expect(page.getByLabel('Team pipeline')).toHaveText('Automatic review')
  await page.getByRole('switch', { name: 'Review visual proof' }).click()
  await page.getByLabel('Maximum cycles').click()
  await page.getByRole('option', { name: '3', exact: true }).click()
  await click('Start goal')
  await expect(page.getByRole('button', { name: 'Review delivery', exact: true })).toBeVisible({
    timeout: 32000,
  })
  await page.getByTitle('Team', { exact: true }).click()
  await page
    .getByRole('region', { name: 'Waiting on you' })
    .getByRole('button', { name: /Check visual proof/ })
    .last()
    .click()
  const editor = page.getByLabel('Team message', { exact: true })
  const button = page.getByRole('button', { name: 'Send to Builder', exact: true })
  await expect(button).toBeDisabled()
  const chat = 'I am reviewing the demo.'
  await editor.fill(chat)
  await editor.press('Enter')
  await expect(page.getByRole('log').getByText(chat, { exact: true })).toBeVisible()
  await expect(button).toBeDisabled()
  const text = 'Check that a mixed cart handles expired discounts.'
  await editor.fill(text)
  await expect(button).toBeEnabled()
  const newer = 'Keep this unsent draft for later.'
  let count = 0
  await page.route('**/api/goals', async (route) => {
    if (route.request().postDataJSON().action !== 'revise-delivery') return route.continue()
    count++
    if (recover && count === 1) return route.abort()
    const response = await route.fetch()
    if (!response.ok()) return route.fulfill({ response })
    if (!recover) await editor.fill(newer)
    await route.abort()
  })
  if (!recover && process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/team-correction.png' })
  const reviewed = page.waitForResponse(
    async (r) =>
      r.url().endsWith('/api/goals') &&
      r.ok() &&
      (await r.json()).some(
        (g: { instructions: string; cycle: number; status: string }) =>
          g.instructions === 'Implement cart pricing from Team' &&
          g.cycle === 3 &&
          g.status === 'review',
      ),
  )
  await button.click()
  if (recover) {
    const request = page
      .getByRole('region', { name: 'Waiting on you' })
      .getByRole('button', { name: /Review changes for cycle 3/ })
    await request.click()
    const handoff = page.getByRole('region', { name: 'Revision handoff' })
    await expect(handoff).toContainText(text)
    await expect(page.locator('.team-direction')).toContainText('Revision pending')
    await expect(handoff).toContainText('Read only')
    await editor.fill(newer)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/team-revision-retry.png' })
    await handoff.getByRole('button', { name: 'Start revision' }).click()
    await expect(request).toHaveCount(0)
  }
  const goal = (await (await reviewed).json()).find(
    (g: { instructions: string }) => g.instructions === 'Implement cart pricing from Team',
  )
  expect(count).toBe(recover ? 2 : 1)
  expect(goal.guides).toHaveLength(1)
  for (const step of goal.steps.slice(-5)) expect(step.prompt).toContain(text)
  await expect(editor).toHaveText(newer)
  await expect(page.getByRole('log').getByText(text, { exact: true })).toHaveCount(1)
  await expect(page.getByRole('button', { name: /Cycle 3 · 3\/3 checks passed/ })).toBeInViewport({
    timeout: 5000,
  })
  await expect(page.getByRole('button', { name: /Cycle 3 · 3\/3 checks passed/ })).toBeVisible()
  await expect(button).toHaveCount(0)
  if (!recover && process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/team-correction-verified.png' })
}
