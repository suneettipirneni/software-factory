import { expect, test } from '@playwright/test'

for (const width of [1440, 320]) {
  test('reply keeps focus, drafts and channel position at ' + width, async ({ page }) => {
    const repo = 'local/messaging'
    const team = Array.from({ length: 16 }, (_, index) => ({
      repo,
      channel: 'general',
      id: String(index),
      author: 'Reviewer',
      body: 'Check the parser before release ' + index,
      created: index + 1,
    }))
    await page.route('**/api/info', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), project: repo } })
    })
    await page.route('**/api/state', (route) =>
      route.fulfill({
        json: route.request().postDataJSON().key ? { revision: '1' } : { team, tasks: [] },
      }),
    )
    await page.goto('/')
    await page.getByTitle('Team', { exact: true }).click()
    const composer = page.getByLabel('Team message')
    await page.setViewportSize({ width, height: 800 })
    await composer.fill('Channel draft')
    const row = page.locator('.team-message').nth(6)
    const reply = row.getByText('Reply', { exact: true })
    await reply.focus()
    const top = () => row.evaluate((el) => el.getBoundingClientRect().top)
    const before = await top()
    await reply.press('Enter')
    await expect(composer).toBeFocused()
    await expect(composer).toHaveValue('')
    await composer.fill('Thread draft')
    await composer.press('Escape')
    await expect(reply).toBeFocused()
    await expect(composer).toHaveValue('Channel draft')
    await expect.poll(top).toBeCloseTo(before, 0)
    await reply.press('Enter')
    await expect(composer).toHaveValue('Thread draft')
    await expect(composer).toBeFocused()
    await expect(
      page.locator('.team-conversation').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).resolves.toBe(true)
    await page.getByTitle('Back to channel').click()
    await expect(reply).toBeFocused()
  })
}
