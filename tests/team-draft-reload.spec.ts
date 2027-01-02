import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

for (const pending of [false, true]) {
  test(
    'a ' +
      (pending ? 'pending' : 'completed') +
      ' answer stays attached to an unsent follow-up after reload',
    async ({ page }) => {
      const start: string[] = []
      let release!: () => void
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      await page.route('**/api/start', async (route) => {
        const payload = route.request().postDataJSON()
        start.push(payload.session.profileId)
        if (pending && start.length === 1) await held
        await route.continue()
      })
      const field = page.getByLabel('Team message', { exact: true })
      const team = () => page.getByTitle('Team', { exact: true }).click()
      const reload = async () => {
        await page.evaluate('window.__factoryFlushWrites()')
        await page.reload()
        await team()
      }
      const answers = page.locator('[data-chat-receipt^="discussion-"]')
      await page.goto('/')
      await team()
      await field.fill('@Builder Check the shipping rules')
      await field.press('Enter')
      try {
        if (pending)
          await expect(page.getByRole('status', { name: 'Waiting for Builder' })).toBeVisible()
        else await expect(answers).toHaveCount(1, { timeout: 15000 })
        await field.fill('What about free shipping?')
        await expect(page.getByLabel('Clear reply target')).toBeVisible()
      } finally {
        release()
      }
      await expect(answers).toHaveCount(1, { timeout: 15000 })
      await reload()
      await expect(field).toHaveText('What about free shipping?')
      await expect(page.getByRole('button', { name: 'Send to Builder' })).toBeVisible()
      expect(start).toEqual(['build'])
      await page.getByLabel('Preview reply context').click()
      await expect(page.getByRole('dialog', { name: 'Reply context' })).toContainText(
        'Check the shipping rules',
      )
      await page.keyboard.press('Escape')
      if (pending) {
        await field.press('Enter')
        await expect(answers).toHaveCount(2, { timeout: 15000 })
        expect(start).toEqual(['build', 'build'])
      } else {
        await page.getByLabel('Clear reply target').click()
        await reload()
        await expect(page.getByRole('button', { name: 'Send to Lead' })).toBeVisible()
        expect(start).toEqual(['build'])
      }
    },
  )
}
