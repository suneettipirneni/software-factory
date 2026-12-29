import { expect, type Page } from '@playwright/test'

// Two simultaneous WebGL canvases compete for the software renderer on Linux.
// Start both reads before editing, then wait for each scene to finish initializing.
export async function loadWindows(page: Page, other: Page) {
  await Promise.all(
    [page, other].map(async (tab) => {
      await tab.setViewportSize({ width: 1100, height: 720 })
      await tab.goto('/')
      await expect(tab.locator('.floor.ready')).toBeVisible({ timeout: 20000 })
    }),
  )
}
