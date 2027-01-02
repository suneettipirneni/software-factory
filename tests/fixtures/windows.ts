import { openView } from './openView'
import { expect, type Page } from '@playwright/test'

// Two simultaneous WebGL canvases compete for the software renderer on Linux.
// Start both reads before editing, then wait for each scene to finish initializing.
export async function loadWindows(page: Page, other: Page) {
  await Promise.all(
    [page, other].map(async (tab) => {
      await tab.setViewportSize({ width: 1100, height: 720 })
      await tab.addInitScript(() => localStorage.setItem('factory.skipWelcome', '1'))
      await tab.goto('/')
      await openView(tab, 'Factory floor')
      await expect(tab.locator('.floor.ready')).toBeVisible({ timeout: 20000 })
    }),
  )
  // Initializing a shared roster must not create a conflict before either tab edits.
  for (const tab of [page, other])
    await expect(tab.getByRole('dialog', { name: 'Workspace changed' })).toHaveCount(0)
}
