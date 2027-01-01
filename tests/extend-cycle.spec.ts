import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
import type { Goal } from '../shared/loops'
for (const surface of ['Team', 'Goals'])
  test(
    surface + ' adds one guided cycle after a skipped test, including a lost response',
    async ({ page }) => {
      const show = (name: string) => page.getByTitle(name, { exact: true }).click()
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const select = (name: string) => button(name).click()
      await page.goto('/')
      await show('Team')
      const editor = page.getByLabel('Team message')
      await editor.fill('Check whether an excess discount creates debt.')
      await select('Post')
      await select('Plan goal')
      await page.getByRole('button', { name: 'Delivery options' }).click()
      await page.getByRole('button', { name: 'Use standard delivery' }).click()
      await page.getByLabel('Goal title').fill('Verify named reruns')
      await page.getByLabel('Desired result').fill('Protect cart prices')
      await page.getByLabel('Success criteria').fill('Clamp excess discount')
      await page.getByRole('combobox', { name: 'Maximum cycles' }).click()
      await page.getByRole('option', { name: '2', exact: true }).click()
      const waitFor = (status: string) =>
        page.waitForResponse(
          async (r) =>
            r.url().endsWith('/api/goals') && r.ok() && (await r.json())[0]?.status === status,
        )
      const completed = waitFor('exhausted')
      await select('Start goal')
      const [initial]: Goal[] = await (await completed).json()
      expect(initial.steps).toHaveLength(7)
      const guide = 'Enable the skipped case and retain the existing assertions.'
      if (surface === 'Team') {
        const reply = page.getByRole('article', { name: 'Delivery · Verify named reruns' })
        await expect(reply).toContainText('Tester could not verify 1 test')
        await expect(page.getByRole('region', { name: 'Waiting on you' })).toContainText(
          'Review or add a cycle',
        )
        if (!(await button('Add cycle 3').isVisible())) {
          await page.getByRole('combobox', { name: 'Delivery to guide' }).click()
          await page.getByRole('option', { name: /Verify named reruns/ }).click()
        }
        await expect(button('Add cycle 3')).toBeDisabled()
        await editor.fill(guide)
      } else {
        await show('Goals')
        await page.getByRole('button', { name: /Guide one more cycle/ }).click()
        await expect(button('Add cycle 3')).toBeDisabled()
        const guidance = page.getByLabel('Instructions for next cycle')
        await guidance.fill(guide)
        const toggle = page.getByRole('button', { name: /Guide one more cycle/ })
        await toggle.click()
        await expect(guidance).toBeHidden()
        await toggle.click()
        await expect(guidance).toHaveValue(guide)
      }
      await expect(page.getByLabel('Extend delivery')).toContainText('Read-only cycle')
      await button('Add cycle 3').scrollIntoViewIfNeeded()
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({
          path: process.env.FACTORY_EVIDENCE + '/extend-' + surface + '.png',
        })
      let attempts = 0
      await page.route('**/api/goals', async (route) => {
        if (route.request().postDataJSON().action !== 'extend-cycle') return route.continue()
        attempts++
        const res = await route.fetch()
        expect(res.ok()).toBeTruthy()
        await route.abort()
      })
      const done = waitFor('review')
      await select('Add cycle 3')
      const [final]: Goal[] = await (await done).json()
      expect(attempts).toBe(1)
      expect(final.id).toBe(initial.id)
      expect(final.budget).toBe(3)
      expect(final.steps.slice(0, 7)).toEqual(initial.steps)
      expect(final.steps.slice(7).map((s) => s.role)).toEqual(['Builder', 'Tester', 'Reviewer'])
      expect(final.guides).toHaveLength(1)
      expect(final.guides![0].thread).toBe(surface === 'Team' ? 'source' : 'goal')
      expect(final.steps[7].directionReceipt).toBe(final.guides![0].receipt)
      expect(final.steps[7].prompt).toContain(guide)
      expect(
        final.steps[8].suites?.some((s) => s.cases?.includes('discount cannot create debt')),
      ).toBe(true)
      await page.reload()
      await show('Goals')
      await expect(button('Review delivery')).toBeVisible()
      await expect(button('Add cycle 3')).toHaveCount(0)
      await expect(page.getByLabel('Pending test reruns')).toHaveCount(0)
      await select('Open source thread')
      const history = page.getByLabel('Test rerun history')
      await page.getByText('Test reruns · 1 cleared').click()
      await expect(history).toContainText('1 named test verified')
      if (surface === 'Team')
        await expect(page.getByText(/Added cycle 3 after SF-/).first()).toBeVisible()
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({
          path: process.env.FACTORY_EVIDENCE + '/extended-' + surface + '.png',
        })
    },
  )
