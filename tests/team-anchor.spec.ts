import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { test } from './fixtures/workspace'

test('a live update appears once, stays in its thread and survives reload', async ({ page }) => {
  const repo = 'local/cart'
  const job = randomUUID()
  const created = Date.now() - 15000
  const body = 'I reproduced the timeout on the last batch.'
  const title = 'Investigate checkout timeouts'
  const teamUpdate = {
    kind: 'finding',
    author: 'Lee',
    repo,
    id: randomUUID(),
    source: 103,
    job,
    body,
    created: created + 1,
  }
  let following = true
  await page.route('**/api/info', async (r) => {
    const response = await r.fetch()
    await r.fulfill({ response, json: { ...(await response.json()), project: repo } })
  })
  await page.route('**/api/state', (r) =>
    r.fulfill({
      json: r.request().postDataJSON().key
        ? { revision: '1' }
        : {
            tasks: [
              {
                repo,
                job,
                createdAt: created,
                id: 103,
                author: 'Lee',
                profile: 'Lee',
                agent: 'Codex',
                source: 'Codex',
                branch: 'main',
                title,
                stage: following ? 'Building' : 'Review',
                seconds: 0,
                following,
                entries: [
                  { kind: 'status', text: body, teamUpdate },
                  { kind: 'assistant', text: body, streaming: following },
                ],
              },
            ],
          },
    }),
  )
  await page.route('**/api/events', () => {})
  await page.goto('/')
  for (const live of [true, false]) {
    if (!live) {
      following = false
      await page.reload()
    }
    await page.getByTitle('Team', { exact: true }).click()
    await page
      .locator('.team-channels')
      .getByRole('button', { name: /^engineering/i })
      .click()
    const root = page.locator('[data-message-id="session-103"]')
    await expect(root).toContainText(title)
    await expect(root).not.toContainText(body)
    await expect(page.getByText(body, { exact: true })).toHaveCount(1)
    if (live) {
      const strip = page.getByRole('region', { name: 'Active project sessions' })
      await expect(strip).not.toContainText(body)
      await expect(strip).toContainText('#engineering')
      await expect(page.getByRole('status', { name: 'Lee is typing' })).toHaveCount(1)
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'session-anchor.png') })
      await strip.getByRole('button', { name: /Lee/ }).click()
      await expect(page.locator('.team-message[data-jump]')).toContainText(body)
      await expect(page.getByText(body, { exact: true })).toHaveCount(1)
    }
  }
})
