import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

for (const width of [320, 1440]) {
  test(`earlier Team history stays ordered and keyboard reachable at ${width}px`, async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width, height: 900 })
    const headers = { Origin: baseURL!, 'X-Factory': '1' }
    const { project, rootPin } = await (
      await page.request.post('/api/info', { headers, data: {} })
    ).json()
    const history = Array.from({ length: 105 }, (_, i) => ({
      id: 'entry-' + i,
      body: 'Log entry ' + i,
      repo: project,
      channel: 'general',
      author: 'You',
      created: 1700000000000 + i,
    }))
    // Recovered journals need not arrive in chronological order.
    const journal = [...history.slice(51), ...history.slice(0, 51)]
    const saved = await page.request.post('/api/state', {
      headers,
      data: { key: 'team', value: journal },
    })
    expect(saved.ok()).toBeTruthy()
    await page.goto('/#root=' + rootPin + '&team=1')
    const log = page.getByRole('log')
    const messages = log.locator('article[data-message-id]')
    const ids = () => messages.evaluateAll((nodes) => nodes.map((node) => node.dataset.messageId))
    const earlier = log.getByRole('button', { name: 'Show earlier messages' })
    const search = page.getByRole('searchbox', { name: 'Search messages' })
    await expect(messages.last()).toContainText('Log entry 104', { timeout: 20000 })
    await expect(earlier).toHaveCount(1)
    const initial = await messages.count()
    expect(initial).toBeLessThan(history.length)
    await earlier.scrollIntoViewIfNeeded()
    await expect.poll(() => messages.count()).toBeGreaterThan(initial)

    await search.fill('Log entry 0')
    await expect(messages).toHaveCount(1)
    await expect(messages.first()).toContainText('Log entry 0')
    await search.fill('no such log entry')
    await expect(log.getByText('No matching messages')).toBeVisible()
    await search.fill('Log entry')
    await expect(messages).toHaveCount(history.length)
    expect(await ids()).toEqual(history.map((entry) => entry.id))
    await search.clear()
    await expect(search).toBeFocused()

    // The oldest message in one mounted page must still be present after
    // revealing the preceding page. Compare against the independent journal.
    for (let i = 0; i < history.length && (await earlier.count()); i++) {
      const before = await messages.count()
      await earlier.focus()
      await earlier.press('Enter')
      await expect.poll(() => messages.count()).toBeGreaterThan(before)
      const actual = await ids()
      expect(actual).toEqual(history.slice(-actual.length).map((entry) => entry.id))
      await expect(messages.first()).toBeFocused()
    }
    expect(await ids()).toEqual(history.map((entry) => entry.id))
    await expect(earlier).toHaveCount(0)
    await page.keyboard.press('Tab')
    await expect(messages.first().locator('button:focus')).toHaveCount(1)
  })
}

test.describe('long channel', () => {
  test.use({ legacyAgents: true })
  test('only mounts nearby rows, keeps the focused chip and restores the newest messages', async ({
    page,
    baseURL,
  }) => {
    const headers = { Origin: baseURL!, 'X-Factory': '1' }
    const { project, rootPin } = await (
      await page.request.post('/api/info', { headers, data: {} })
    ).json()
    const value = Array.from({ length: 500 }, (_, i) => ({
      id: 'chat-' + i,
      repo: project,
      channel: 'general',
      author: 'You',
      created: 1700000000000 + i,
      body:
        i === 499
          ? '@Reviewer, check this. \x60@Reviewer\x60 [**@Reviewer**](https://example.org)'
          : 'Log ' + i + ' ' + 'with detail '.repeat(i % 10),
    }))
    expect(
      (await page.request.post('/api/state', { headers, data: { key: 'team', value } })).ok(),
    ).toBeTruthy()
    await page.goto('/#root=' + rootPin + '&team=1')
    const log = page.getByRole('log')
    const chip = log.locator('button.team-mention')
    await expect(chip).toHaveCount(1)
    await expect(chip).toBeInViewport()
    await chip.focus()
    const viewport = page.locator('.team-conversation .scroll-fade-y')
    await viewport.evaluate((el) => (el.scrollTop = 0))
    await expect(log.locator('[data-chat-key="chat-0"]')).toBeInViewport()
    await expect(chip).toBeFocused()
    expect(await log.locator('[data-chat-key]').count()).toBeLessThan(80)
    await page.setViewportSize({ width: 320, height: 780 })
    await viewport.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await expect(chip).toBeInViewport()
    await chip.press('Enter')
    await expect(page.getByRole('dialog', { name: 'Teammate profile' })).toContainText('Reviewer')
  })
})
