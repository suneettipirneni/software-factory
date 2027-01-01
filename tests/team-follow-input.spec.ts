import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

for (const width of [320, 1440]) {
  test.describe(`Team follow at ${width}px`, () => {
    test.use({ hasTouch: width === 320, viewport: { width, height: 900 } })
    test('repeat inputs toggle the subscription only once and persist across reload', async ({
      page,
      baseURL,
    }) => {
      const headers = { Origin: baseURL!, 'X-Factory': '1' }
      const { project: repo, rootPin } = await (
        await page.request.post('/api/info', { headers, data: {} })
      ).json()
      const post = {
        repo,
        channel: 'general',
        author: 'You',
        id: 'audit',
        body: 'Audit checkout',
        created: 1,
      }
      const saved = await page.request.post('/api/state', {
        headers,
        data: { key: 'team', value: [post] },
      })
      expect(saved.ok()).toBeTruthy()
      const row = page.locator('article[data-message-id="audit"]')
      const controls = width === 320 ? page.getByRole('dialog', { name: 'Message actions' }) : row
      const follow = controls.getByTitle('Follow thread', { exact: true })
      const unfollow = controls.getByTitle('Unfollow thread', { exact: true })
      async function open() {
        await page.goto('/#root=' + rootPin + '&team=1')
        if (width === 320) await row.getByRole('button', { name: 'More message actions' }).click()
      }
      async function reopen(following: boolean) {
        await page.evaluate('window.__factoryFlushWrites()')
        const state = await page.request.post('/api/state', { headers, data: {} })
        expect(state.ok()).toBeTruthy()
        const { teamFollows } = await state.json()
        const subscription = { repo, channel: post.channel, root: post.id }
        expect(teamFollows).toEqual(following ? [expect.objectContaining(subscription)] : [])
        await page.goto('about:blank')
        await open()
      }
      await open()
      await expect(follow).toHaveAttribute('aria-pressed', 'false')
      if (width === 320) {
        await follow.scrollIntoViewIfNeeded()
        const box = await follow.boundingBox()
        if (!box) throw Error('Follow control is outside the message menu')
        const x = box.x + box.width / 2
        const y = box.y + box.height / 2
        await page.touchscreen.tap(x, y)
        await page.touchscreen.tap(x, y)
      } else await follow.dblclick()
      await expect(unfollow).toHaveAttribute('aria-pressed', 'true')
      await reopen(true)
      await unfollow.focus()
      await page.keyboard.down('Enter')
      await page.evaluate('window.__factoryFlushWrites()')
      await page.keyboard.down('Enter')
      await page.keyboard.up('Enter')
      await expect(follow).toHaveAttribute('aria-pressed', 'false')
      await reopen(false)
      await expect(follow).toHaveAttribute('aria-pressed', 'false')
    })
  })
}
