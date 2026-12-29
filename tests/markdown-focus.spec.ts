import { expect, test } from '@playwright/test'

for (const move of [false, true]) {
  test(
    'loading the Team highlighter ' +
      (move ? 'leaves focus in the composer' : 'preserves the focused code viewport'),
    async ({ page, baseURL }) => {
      for (const key of ['tasks', 'team']) {
        const saved = await page.request.post('/api/state', {
          headers: { Origin: baseURL!, 'X-Factory': '1' },
          data: { key, value: [] },
        })
        expect(saved.ok()).toBeTruthy()
      }
      // Stall only the renderer for fenced code. The test exercises both
      // the plain Suspense fallback and its replacement after highlighting.
      let finish!: () => void
      const gate = new Promise<void>((resolve) => {
        finish = resolve
      })
      await page.route('**/highlighted-body-*.js', async (route) => {
        await gate
        await route.continue()
      })
      try {
        await page.goto('/')
        await page.getByTitle('Team', { exact: true }).click()
        await page.setViewportSize({ width: 320, height: 740 })
        const composer = page.getByLabel('Team message')
        await composer.fill(
          [
            'Check `total`',
            '```js',
            'assert.equal(total(500, 700), 0, "An oversized rebate must never create a negative price")',
            '```',
          ].join('\n'),
        )
        await composer.press('Enter')
        const code = page.getByRole('region', { name: 'Code block' })
        await expect(code).toContainText('An oversized rebate')
        await expect(
          page.locator('[data-streamdown="inline-code"]').filter({ hasText: 'total' }),
        ).not.toHaveAttribute('tabindex', '0')
        await code.evaluate((el) => el.setAttribute('data-test-fallback', 'true'))
        await code.press('ArrowRight')
        await expect(code).toBeFocused()
        const position = await code.evaluate((el) => el.scrollLeft)
        expect(position).toBeGreaterThan(0)
        if (move) await composer.focus()
        finish()
        await expect(code).not.toHaveAttribute('data-test-fallback', 'true')
        await expect(move ? composer : code).toBeFocused()
        if (!move) expect(await code.evaluate((el) => el.scrollLeft)).toBe(position)
      } finally {
        finish()
      }
    },
  )
}
