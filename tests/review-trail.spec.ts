import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
import type { Goal } from '../shared/loops'

test('a rejected criterion links both subsequent briefs and the fresh review after reload', async ({
  page,
}) => {
  test.setTimeout(60000)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const team = () => page.getByTitle('Team', { exact: true }).click()
  await page.goto('/')
  await team()
  await page.getByLabel('Team message').fill('Review checkout totals')
  await click('Post')
  await click('Plan goal')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Enforce criterion retries')
  await page.getByLabel('Desired result').fill('Implement cart pricing')
  await page.getByLabel('Success criteria').fill('Price exact\nEmpty cart supported')
  const done = page.waitForResponse(
    async (response) =>
      response.url().endsWith('/api/goals') &&
      response.ok() &&
      (await response.json())[0]?.status === 'review',
  )
  await click('Start goal')
  const [goal]: Goal[] = await (await done).json()
  const steps = goal.steps
  for (const step of steps.slice(4)) {
    expect(step.recheck?.reviewJob).toBe(steps[3].job)
    expect(step.recheck?.numbers).toEqual([2])
    expect(step.prompt.slice(step.recheck!.offset)).toMatch(
      /^Criterion 2 · Handle the empty cart\.\n/,
    )
  }
  await page.reload()
  await team()
  const reply = page.getByRole('article', { name: 'Delivery · Enforce criterion retries' })
  await reply.getByText('Review history · 1 of 1 resolved').click()
  const history = reply.getByLabel('Criterion 2 history')
  await expect(history).toContainText('Empty cart supported')
  await expect(history).toContainText('Handle the empty cart.')
  await expect(history).toContainText('Empty cart verified.')
  await expect(history).not.toContainText('Price verified again.')
  for (const step of steps.slice(3)) {
    await expect(
      history.getByRole('button', { name: step.agent + ' · SF-' + step.id }),
    ).toBeVisible()
  }
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/review-trail.png' })
  await page.setViewportSize({ width: 320, height: 810 })
  await expect.poll(() => reply.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await history.scrollIntoViewIfNeeded()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/review-trail-mobile.png' })
  await history.getByRole('button', { name: steps[4].agent + ' · SF-' + steps[4].id }).click()
  await expect(page.locator('.inspector')).toContainText('SF-' + steps[4].id)
  const brief = page.getByLabel('Review feedback in this brief')
  await expect(brief).toContainText('Handle the empty cart.')
  await brief.scrollIntoViewIfNeeded()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/review-brief.png' })
  await brief.getByRole('button', { name: 'Review SF-' + steps[3].id }).click()
  await expect(page.locator('.inspector')).toContainText('SF-' + steps[3].id)
  await expect(brief).toHaveCount(0)
})
