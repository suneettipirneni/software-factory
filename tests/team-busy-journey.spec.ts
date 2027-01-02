import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

for (const width of [320, 1440]) {
  test.describe(`Team at ${width}px`, () => {
    test.use({ hasTouch: width === 320 })
    test(`Team keeps a draft across live work and recovers one post at ${width}px`, async ({
      page,
      baseURL,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      const headers = { Origin: new URL(baseURL!).origin, 'X-Factory': '1' }
      const info = await page.request.post('/api/info', { headers, data: {} })
      expect(info.ok()).toBeTruthy()
      const { project: repo, rootPin } = await info.json()
      const team = Array.from({ length: 100 }, (_, index) => ({
        repo,
        author: 'You',
        channel: 'general',
        id: 'busy-' + index,
        created: 1700000000000 + index,
        // Search must include both ends of the journal, even when only recent rows are mounted.
        body:
          index === 0 ? 'release marker 01' : index === 99 ? 'release marker 02' : 'Note ' + index,
      }))
      const seed = await page.request.post('/api/state', {
        headers,
        data: { key: 'team', value: team },
      })
      expect(seed.ok()).toBeTruthy()
      const open = () => page.goto('/#root=' + rootPin + '&team=1')
      async function selectChannel(name: string) {
        const list = page.locator('.team-channels')
        const picker = list.getByRole('button', { name: 'Channels', exact: true })
        if ((await picker.isVisible()) && (await picker.getAttribute('aria-expanded')) === 'false')
          await picker.click()
        await list.getByRole('button', { name: new RegExp('^' + name, 'i') }).click()
      }
      const field = page.getByLabel('Team message', { exact: true })
      const search = page.getByRole('searchbox', { name: 'Search messages' })
      const messages = page.locator('.team-message')
      const draft = 'Ship notes'
      const post = messages.filter({ hasText: draft })
      await open()
      await expect(field).toBeVisible({ timeout: 15000 })
      await field.pressSequentially(draft)
      await expect(field).toBeFocused()
      await selectChannel('engineering')
      if (width === 320) await expect(page.locator('.room-picker')).toBeFocused()
      await expect(field).toHaveText('')
      await field.fill('How should we test refunds?')
      await field.press('Enter')
      await expect(page.locator('[data-chat-receipt^="discussion-"]')).toContainText(
        'Factory ready',
        {
          timeout: 15000,
        },
      )
      await selectChannel('general')
      await expect(field).toHaveJSProperty('innerText', draft)
      await search.pressSequentially('release marker')
      await expect(search).toBeFocused()
      await expect(messages).toHaveCount(2)
      await expect(messages).toContainText(['release marker 01', 'release marker 02'])
      await search.press('Escape')
      await expect(search).toHaveValue('')
      await expect(search).toBeFocused()
      await expect(field).toHaveJSProperty('innerText', draft)

      // Reject both the initial write and automatic flush retries until manual recovery.
      let offline = true
      await page.route('**/api/state', (route) =>
        offline && route.request().postDataJSON().key === 'team'
          ? route.fulfill({ status: 503, json: { error: 'Journal unavailable' } })
          : route.continue(),
      )
      await page.getByRole('button', { name: /^Post( only)?$/ }).dblclick()
      const failed = page.getByRole('alert').filter({ hasText: 'Post not confirmed' })
      await expect(failed).toBeVisible()
      await expect(field).toHaveJSProperty('innerText', draft)
      await expect(post).toHaveCount(1)
      const optimisticId = await post.getAttribute('data-message-id')
      expect(optimisticId).toBeTruthy()
      offline = false
      await failed.getByRole('button', { name: 'Retry save' }).click()
      await expect(field).toHaveText('')
      const reopen = async (pinned: boolean) => {
        await page.evaluate('window.__factoryFlushWrites()')
        await page.goto('about:blank')
        await open()
        await expect(post).toHaveCount(1, { timeout: 15000 })
        await expect(post).toHaveAttribute('data-message-id', optimisticId!)
        await expect(post.getByLabel('Pinned', { exact: true })).toHaveCount(pinned ? 1 : 0)
        await expect(field).toHaveText('')
      }
      await reopen(false)
      for (const action of ['Pin message', 'Unpin message']) {
        let controls = post
        if (width === 320) {
          await post.getByRole('button', { name: 'More message actions' }).click()
          controls = page.getByRole('dialog', { name: 'Message actions' })
        }
        const toggle = controls.getByTitle(action, { exact: true })
        if (action === 'Pin message') {
          // Keep the first toggle in flight through both clicks.
          let release!: () => void
          const pending = new Promise<void>((resolve) => {
            release = resolve
          })
          await page.route('**/api/state', async (route) => {
            if (route.request().postDataJSON().key === 'team') await pending
            await route.continue()
          })
          try {
            if (width === 320) {
              const box = await toggle.boundingBox()
              if (!box) throw Error('Pin control is outside the message menu')
              const x = box.x + box.width / 2
              const y = box.y + box.height / 2
              await page.touchscreen.tap(x, y)
              await page.touchscreen.tap(x, y)
            } else await toggle.dblclick()
            await controls.getByTitle('Acknowledge', { exact: true }).click()
            if (width === 320) await page.keyboard.press('Escape')
            await search.fill('release marker')
          } finally {
            release()
          }
          await page.evaluate('window.__factoryFlushWrites()')
          await expect(search).toBeFocused()
          await expect(search).toHaveValue('release marker')
          await expect(messages).toContainText(['release marker 01', 'release marker 02'])
        } else {
          await toggle.focus()
          await page.keyboard.down('Enter')
          await page.evaluate('window.__factoryFlushWrites()')
          await page.keyboard.down('Enter')
          await page.keyboard.up('Enter')
        }
        await reopen(action === 'Pin message')
        await expect(post.getByLabel('Acknowledged', { exact: true })).toHaveCount(1)
      }
    })
  })
}
