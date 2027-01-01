import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'

test('Team exposes the failed assignment and its independent passing rerun', async ({ page }) => {
  test.setTimeout(60000)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const team = () => page.getByTitle('Team', { exact: true }).click()
  await page.goto('/')
  await team()
  await page.getByLabel('Team message').fill('Verify discount clamping')
  await click('Post')
  await click('Plan goal')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Stall checkout verification')
  await page.getByLabel('Desired result').fill('Check the minimum checkout price')
  await page.getByLabel('Success criteria').fill('Discounts cannot make the total negative')
  await page.getByRole('combobox', { name: 'Maximum cycles' }).click()
  await page.getByRole('option', { name: '3', exact: true }).click()
  await click('Start goal')
  const reply = page.getByRole('article', { name: 'Delivery · Stall checkout verification' })
  await expect(reply).toContainText('Repeated failure', { timeout: 22000 })
  const history = reply.getByLabel('Test rerun history')
  await expect(history).toContainText('1 pending')
  await reply.hover()
  await reply.focus()
  await expect
    .poll(() =>
      reply.evaluate((el) => {
        const style = getComputedStyle(el)
        const parent = el.closest('[role=log]')!.getBoundingClientRect()
        const bounds = el.getBoundingClientRect()
        return (
          parseFloat(style.borderRadius) > 0 &&
          style.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
          bounds.left >= parent.left &&
          bounds.right <= parent.right &&
          el.scrollWidth <= el.clientWidth + 1
        )
      }),
    )
    .toBe(true)
  if (process.env.FACTORY_EVIDENCE)
    await reply.screenshot({ path: process.env.FACTORY_EVIDENCE + '/delivery-focused.png' })
  await expect(reply).not.toContainText('-10 !== 0')
  const retry = page.getByRole('region', { name: 'Retry paused delivery' })
  if (!(await retry.isVisible())) {
    await page.getByRole('combobox', { name: 'Delivery to guide' }).click()
    await page.getByRole('option', { name: /Stall checkout verification/ }).click()
  }
  const resume = retry.getByRole('button', { name: 'Resume with cycle 3 of 3' })
  await expect(resume).toBeDisabled()
  const editor = page.getByLabel('Team message')
  const note = 'I am checking the rounding policy.'
  await editor.fill(note)
  await click('Post')
  await expect(page.getByRole('log').getByText(note, { exact: true })).toBeVisible()
  await expect(resume).toBeDisabled()
  await expect(reply).toContainText('Repeated failure')
  const text = 'Verify clamping before retrying.'
  await editor.fill(text)
  await expect(resume).toBeEnabled()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/rerun-required.png' })
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 320, height: 740 })
  await expect(resume).toBeVisible()
  await expect.poll(() => reply.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await expect.poll(() => retry.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/retry-mobile.png' })
  await page.setViewportSize(size)
  const followup = 'Also consider refunds.'
  let release!: () => void
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  let calls = 0
  await page.route('**/api/goals', async (route) => {
    if (route.request().postDataJSON().action !== 'retry-stall') return route.continue()
    calls++
    const res = await route.fetch()
    if (!res.ok()) return route.fulfill({ response: res })
    await waiting
    await route.abort()
  })
  await resume.click()
  try {
    await expect.poll(() => calls).toBe(1)
    await editor.fill(followup)
  } finally {
    release()
  }
  await expect(reply).toContainText('Ready for review', { timeout: 18000 })
  expect(calls).toBe(1)
  await expect(editor).toHaveText(followup)
  await expect(page.getByText(/Retry after SF-/).first()).toBeVisible()
  await page.reload()
  await team()
  await reply.getByText('Test reruns · 1 cleared').click()
  await expect(history).toContainText('Cycle 2 → Tester · Cycle 3')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/rerun-cleared.png' })
  await reply.getByText(/Agent handoffs ·/).click()
  const assignments = reply.getByRole('list', { name: 'Delivery assignments' })
  const retryRow = assignments.getByRole('listitem').filter({ hasText: 'Your retry instructions' })
  await expect(retryRow).toHaveCount(1)
  await expect(retryRow).toContainText('You → Builder')
  await expect(
    assignments.getByRole('listitem').filter({ hasText: 'Cycle 3' }).nth(1),
  ).toContainText('Builder → Tester')
  await retryRow.getByRole('button', { name: 'Transcript' }).click()
  const direction = page.getByLabel('Your retry instructions')
  await expect(direction).toContainText(text)
  await expect(direction).not.toContainText(followup)
  await expect(page.locator('.handoff')).toContainText('Handed off by You')
  const overview = page.getByLabel('Assignment overview')
  await expect(overview).toContainText('Builder · Cycle 3 · 1 check')
  await expect(overview).toContainText('Check the minimum checkout price')
  await direction.scrollIntoViewIfNeeded()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/retry-assignment.png' })
  await page.setViewportSize({ width: 320, height: 740 })
  const card = page.getByLabel('Session handoff')
  await card.scrollIntoViewIfNeeded()
  await expect.poll(() => card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/retry-assignment-mobile.png' })
  await click('Full prompt')
  await expect(page.locator('.turn-user').first()).toContainText('Operator guidance: ' + text)
  await page.setViewportSize(size)
  await page.reload()
  await team()
  await reply.getByText('Test reruns · 1 cleared').click()
  await history.getByRole('button', { name: 'View rerun' }).click()
  await expect(page.getByRole('tab', { name: 'Commands' })).toHaveAttribute('aria-selected', 'true')
})

test('Builder discovery is linked from Team and Goals even if the reviewer claims success', async ({
  page,
}) => {
  test.setTimeout(60000)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const team = () => page.getByTitle('Team', { exact: true }).click()
  await page.goto('/')
  await team()
  await page.getByLabel('Team message').fill('Verify discount clamping')
  await click('Post')
  await click('Plan goal')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Verify Builder regression')
  await page.getByLabel('Desired result').fill('Check the minimum checkout price')
  await page.getByLabel('Success criteria').fill('Discounts cannot make the total negative')
  await page.getByRole('combobox', { name: 'Maximum cycles' }).click()
  await page.getByRole('option', { name: '1', exact: true }).click()
  await click('Start goal')
  const reply = page.getByRole('article', { name: 'Delivery · Verify Builder regression' })
  const history = reply.getByLabel('Test rerun history')
  await expect(history).toContainText('Tester could not verify 1 test', { timeout: 22000 })
  await expect(history).toContainText('Builder · Cycle 1')
  await expect(history.getByRole('button', { name: 'Incomplete rerun · Cycle 1' })).toBeVisible()
  await expect(reply).toContainText('Cycle limit reached')
  if (process.env.FACTORY_EVIDENCE)
    await reply.screenshot({ path: process.env.FACTORY_EVIDENCE + '/builder-recheck.png' })
  await reply.getByRole('button', { name: 'Open goal' }).click()
  await expect(page.getByLabel('Required named tests')).toHaveText('checkout minimum')
  await page.getByRole('button', { name: 'Failure · Cycle 1', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Commands' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.inspector')).toContainText('checkout minimum')
})
