import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
import type { Goal } from '../shared/loops'

test('a Team decision retries just the waiting assignment after a lost response', async ({
  page,
}) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const editor = page.getByLabel('Team message')
  await editor.fill('Review invoice rounding')
  await click('Post')
  await click('Plan goal')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Resolve tax policy')
  await page.getByLabel('Desired result').fill('Review rounding rules')
  await page.getByLabel('Success criteria').fill('Consistent tax')
  await click('Start goal')
  const reply = page.getByRole('article', { name: 'Delivery · Resolve tax policy' })
  await expect(reply).toContainText('Answer needed', { timeout: 18000 })
  await reply.getByRole('button', { name: 'Open goal' }).click()
  const panel = page.getByLabel('Delivery question')
  await expect(panel).toContainText('Round each line or the final invoice?')
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/waiting-goal.png' })
  await expect(page.getByLabel('Cycle sessions')).toContainText('Needs input')
  await click('Open source thread')
  await expect(panel).toBeVisible()
  const queue = page.getByRole('region', { name: 'Waiting on you' })
  const pending = queue.getByRole('button', { name: /Question .*Round each line/ })
  await expect(pending).toBeVisible()
  await editor.fill('Hold this source draft')
  await queue.getByRole('button', { name: /Waiting on you/ }).click()
  await expect(pending).toBeHidden()
  await queue.getByRole('button', { name: /Waiting on you/ }).click()
  await pending.click()
  await expect(page.locator('.team-location')).toContainText('Thread · #goals')
  await expect(page.locator('.team-message[data-jump=true]')).toContainText('Round each line')
  await expect(editor).toHaveText('')
  await expect(panel).toBeVisible()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/waiting-queue.png' })
  await click('Return to source thread')
  await expect(editor).toHaveText('Hold this source draft')
  await expect(page.getByRole('button', { name: 'Answer & retry' })).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Delivery to guide' }).click()
  await page.getByRole('option', { name: /Resolve tax policy/ }).click()
  const answer = 'Round once at the end.'
  await editor.fill(answer)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/waiting-team.png' })
  let calls = 0
  await page.route('**/api/goals', async (route) => {
    if (route.request().postDataJSON().action !== 'answer-blocker') return route.continue()
    calls++
    const res = await route.fetch()
    if (!res.ok()) return route.fulfill({ response: res })
    await route.abort()
  })
  const recovered = page.waitForResponse(
    async (r) =>
      r.url().endsWith('/api/goals') && r.ok() && (await r.json())[0]?.steps?.length >= 3,
  )
  await click('Answer & retry')
  const goal: Goal = (await (await recovered).json())[0]
  expect(goal.steps.slice(0, 3).map((s) => [s.role, s.cycle])).toEqual([
    ['Lead', 1],
    ['Builder', 1],
    ['Builder', 1],
  ])
  expect(goal.steps[2].prompt).toContain(answer)
  expect(goal.guides?.[0].blockerId).toBe(goal.steps[1].blockerId)
  await expect(panel).toHaveCount(0)
  await expect(queue).toHaveCount(0)
  await expect(editor).toHaveText('')
  await expect(page.getByText(answer, { exact: true })).toBeVisible()
  await expect(page.getByText('Answered', { exact: true })).toBeVisible()
  expect(calls).toBe(1)
  await page.getByRole('button', { name: /Decision briefs/ }).click()
  await expect(
    page.getByRole('region', { name: 'Decision for SF-' + goal.steps[1].id }),
  ).toContainText('Round each line or the final invoice?')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/decision-team.png' })
  await reply.getByRole('button', { name: 'Open goal' }).click()
  await page.getByRole('button', { name: /Operator decisions/ }).click()
  const record = page.getByRole('region', { name: 'Decision for SF-' + goal.steps[1].id })
  await expect(record).toContainText(answer)
  await expect(record).toContainText('Round each line or the final invoice?')
  await expect(record).toContainText(/Reviewer · SF-/, { timeout: 20000 })
  await page.setViewportSize({ width: 390, height: 844 })
  await record.scrollIntoViewIfNeeded()
  expect(await record.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/decision-history.png' })
  await page.setViewportSize({ width: 1360, height: 900 })
  const trace = page.locator('.goal-handoffs')
  const row = trace
    .locator(':scope > [data-slot=trace-collapsible]')
    .filter({ hasText: 'Round each line or the final invoice?' })
  const trigger = row.locator(':scope > button')
  await trigger.click()
  const detail = row.locator('[data-slot=trace-collapsible-content-inner]').first()
  await expect(detail).toBeVisible()
  const geometry = await row.evaluate((el) => {
    const icon = el.querySelector('[data-slot=trace-icon]')!.getBoundingClientRect()
    const rail = getComputedStyle(el, '::before')
    const parts = [
      '[data-slot=trace-title]',
      '.goal-handoff-note',
      '[data-slot=trace-collapsible-content-inner]',
    ].map((selector) => el.querySelector(selector)!)
    return {
      center: icon.x + icon.width / 2 - el.getBoundingClientRect().x,
      line: parseFloat(rail.left),
      positions: parts.map((part) => part.getBoundingClientRect().left),
      borders: parts.map((part) => getComputedStyle(part).borderLeftWidth),
    }
  })
  expect(geometry.line).toBeCloseTo(geometry.center)
  expect(new Set(geometry.positions).size).toBe(1)
  expect(geometry.borders).toEqual(['0px', '0px', '0px'])
  if (process.env.FACTORY_EVIDENCE)
    await trace.screenshot({ path: process.env.FACTORY_EVIDENCE + '/handoff-rail.png' })
  await trigger.click()
  await expect(detail).toBeHidden()
  await expect(row.locator('.goal-handoff-note')).toBeVisible()
  await record.getByRole('button', { name: 'Builder · SF-' + goal.steps[2].id }).click()
  await expect(page.locator('.inspector')).toContainText('SF-' + goal.steps[2].id)
  await expect(page.locator('.handoff')).toContainText('Handed off by You')
  await expect(page.locator('.handoff').getByLabel('Your decision')).toContainText(answer)
})
