import { expect, test } from '@playwright/test'

for (const width of [320, 390]) {
  test.describe(`Team direct link at ${width}px`, () => {
    test.use({ viewport: { width, height: 760 }, isMobile: true, hasTouch: true })

    test('keeps the whole workspace visible on initial navigation', async ({ page, baseURL }) => {
      const result = await page.request.post('/api/info', {
        headers: { Origin: new URL(baseURL!).origin, 'X-Factory': '1' },
        data: {},
      })
      expect(result.ok()).toBeTruthy()
      const { rootPin } = await result.json()
      await page.goto('/#root=' + rootPin + '&team=1')
      await expect(page.locator('.team-conversation')).toBeVisible()
      await expect(page.getByTitle('Repository', { exact: true })).toBeVisible()
      await expect(page.locator('.topbar .checkout-selector')).toBeHidden()

      // The panel can scroll to the right to reveal #general while html still fits.
      // Check both visible edges after the channel strip has finished positioning.
      await page.evaluate(() => document.fonts.ready)
      for (const selector of ['.topbar', '.desk']) {
        const box = await page.locator(selector).boundingBox()
        expect(box?.x).toBeCloseTo(0, 0)
        expect(box?.width).toBeCloseTo(width, 0)
      }
      expect(await page.locator('.workspace-pane').evaluate((el) => el.scrollLeft)).toBe(0)
    })
  })
}
