import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test('cancel and retry the exact Behavior turn without repeating the plan or build', async ({
  page,
}) => {
  const open = () => page.getByTitle('Goals', { exact: true }).click()
  const action = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await open()
  await action('New goal').click()
  await page.getByLabel('Goal title').fill('Interrupt Behavior')
  await page.getByLabel('Desired result').fill('Verify the checkout floor')
  await page.getByLabel('Success criteria').fill('Price cannot be negative')
  await page.getByLabel('Team pipeline').click()
  await page.getByRole('option', { name: 'Automatic review' }).click()
  await action('Start goal').click()
  const cancel = action('Cancel turn · Tester · Behavior')
  await expect(cancel).toBeVisible({ timeout: 15000 })
  await action('Pause after turn').click()
  let interrupts = 0
  await page.route('**/api/goals', async (route) => {
    if (route.request().postDataJSON().action !== 'cancel-turn') return route.continue()
    interrupts++
    expect((await route.fetch()).ok()).toBe(true)
    await route.abort()
  })
  await cancel.click()
  await expect(
    page.getByText('Turn cancelled. Retry this assignment to continue.', { exact: true }),
  ).toBeVisible()
  expect(interrupts).toBe(1)
  await expect(page.getByText(/Failed to fetch/)).toHaveCount(0)
  await page.reload()
  await open()
  const retry = action('Retry Tester · Behavior')
  await expect(retry).toBeVisible()
  const graph = page.getByRole('group', { name: 'Handoff graph' })
  await expect(graph).toContainText('Cancelled')
  await page.getByLabel('Additional guidance').fill('Continue the price check')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/cancel-turn.png' })
  await retry.click()
  await expect(page.getByText('Automatically approved locally', { exact: true })).toBeVisible({
    timeout: 25000,
  })
  await expect(page.getByTitle('Needs review', { exact: true }).locator('small')).toHaveCount(0)
  await graph.getByRole('button', { name: /View cycle 1/ }).click()
  await expect(graph.locator('.cycle-node button')).toHaveCount(7)
  await expect(graph).toContainText('Retried by you')
  await expect(graph).toContainText('Cancelled')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/cancel-retried.png' })
})

test('Team interrupts and retries the selected read-only assignment without consuming a draft', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const editor = page.getByLabel('Team message')
  await editor.fill('Investigate pricing')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('Post')
  await click('Plan goal')
  await page.getByLabel('Goal title').fill('Interrupt Behavior')
  await page.getByLabel('Desired result').fill('Check store discounts')
  await page.getByLabel('Success criteria').fill('Price stays positive')
  await page.getByLabel('Team pipeline').click()
  await page.getByRole('option', { name: 'Automatic review' }).click()
  await click('Start goal')
  const reply = page.getByRole('article', { name: 'Delivery · Interrupt Behavior' })
  const cancel = reply.getByRole('button', { name: 'Cancel turn · Tester · Behavior' })
  await expect(cancel).toBeVisible({ timeout: 15000 })
  await editor.fill('Keep this in Team')
  await cancel.click()
  const retry = reply.getByRole('button', { name: 'Retry Tester · Behavior' })
  await expect(retry).toBeVisible()
  await expect(editor).toHaveText('Keep this in Team')
  if (process.env.FACTORY_EVIDENCE)
    await reply.screenshot({ path: process.env.FACTORY_EVIDENCE + '/team-cancel.png' })
  await retry.click()
  await expect(reply).toContainText('Automatically approved locally', { timeout: 24000 })
  await expect(editor).toHaveText('Keep this in Team')
})
