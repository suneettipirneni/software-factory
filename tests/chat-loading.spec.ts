import { expect, test } from '@playwright/test'
import { join } from 'node:path'

// Serve the built offline renderer without a live account or a workspace.
// Loading formatted messages must not be a prerequisite for composing.
for (const missing of [false, true]) {
  test(
    'chat cold start and ' + (missing ? 'missing' : 'delayed') + ' formatting bundle',
    async ({ page }) => {
      let requested = false
      let release!: () => void
      const ready = new Promise<void>((resolve) => {
        release = resolve
      })
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.route('**/*', async (route) => {
        const path = new URL(route.request().url()).pathname
        if (path === '/') return route.fulfill({ path: 'dist/index.html' })
        if (!/^\/assets\/[\w.-]+$/.test(path)) return route.abort()
        if (path.startsWith('/assets/RichMessage-')) {
          requested = true
          if (missing) return route.abort()
          await ready
        }
        return route.fulfill({ path: join('dist', path) })
      })
      try {
        await page.goto('http://127.0.0.1/')
        const field = page.getByLabel('Team message', { exact: true })
        await expect(field).toBeVisible()
        expect(requested).toBeFalsy()
        await field.fill('**Piano lessons**')
        await page.getByRole('button', { name: 'Post', exact: true }).click()
        const row = page.locator('article[data-message-id]').last()
        await expect.poll(() => requested).toBeTruthy()
        await expect(row).toContainText('**Piano lessons**')
        await field.fill('Keep this draft')
        release()
        if (!missing)
          await expect(
            row.locator('[data-streamdown=strong], strong').filter({ hasText: 'Piano lessons' }),
          ).toBeVisible()
        await expect(field).toHaveText('Keep this draft')
        await expect(field).toBeFocused()
        await page.setViewportSize({ width: 320, height: 780 })
        const channels = page.locator('.room-picker')
        await channels.click()
        await page
          .locator('.team-channels')
          .getByRole('button', { name: /^engineering/i })
          .press('Enter')
        await expect(channels).toBeFocused()
        await expect(field).toHaveText('')
        await channels.click()
        await page
          .locator('.team-channels')
          .getByRole('button', { name: /^general/i })
          .click()
        await expect(field).toHaveText('Keep this draft')
        await expect(row).toContainText(missing ? '**Piano lessons**' : 'Piano lessons')
        expect(errors).toEqual([])
      } finally {
        release()
      }
    },
  )
}
