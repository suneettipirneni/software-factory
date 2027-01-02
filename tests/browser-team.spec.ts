import { openView } from './fixtures/openView'
import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'

test('only selected browser issues reach the engineering draft and two explicit read-only speakers', async ({
  page,
}) => {
  const site = createServer((req, res) => {
    if (req.url?.startsWith('/inventory')) {
      res.writeHead(503)
      res.end('PRIVATE_RESPONSE')
      return
    }
    res.setHeader('Content-Type', 'text/html')
    res.end(
      `<title>PRIVATE_TITLE</title><body style="background:#14141b;color:white;font:18px system-ui;padding:40px"><h1>Checkout</h1>Unable to verify inventory<script>console.warn("PRIVATE_CONSOLE");fetch('/inventory?key=PRIVATE_TOKEN')</script></body>`,
    )
  })
  site.listen(0, '127.0.0.1')
  await once(site, 'listening')
  try {
    const addr = site.address()
    if (!addr || typeof addr === 'string') throw Error()
    const turns: {
      access: string
      prompt: string
      browser?: unknown
      session: { handoff: { channel: string; discussion: string } }
    }[] = []
    page.on('request', (r) => {
      if (r.url().endsWith('/api/start')) turns.push(r.postDataJSON())
    })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const browser = () => openView(page, 'Browser')
    const draft = page.getByLabel('Team message', { exact: true })
    await page.goto('/')
    await page.getByTitle('Team', { exact: true }).click()
    await page.locator('.team-channels button').filter({ hasText: 'review' }).first().click()
    await draft.fill('Existing review note')
    await browser()
    const address = page.getByLabel('Local address')
    await address.fill('http://127.0.0.1:' + addr.port + '/?token=PRIVATE_URL')
    await address.press('Enter')
    const select = async () => {
      await button('Browser diagnostics').click({ timeout: 18000 })
      await page.getByRole('checkbox', { name: /Select GET fetch · HTTP 503/ }).click()
    }
    await select()
    await button('Draft in #review').click()
    await expect(draft).toHaveText(/Existing review note[\s\S]*HTTP 503/)
    await expect(button('Ask both')).toHaveCount(0)
    await browser()
    await select()
    await button('Console').click()
    await expect(button('Draft in #engineering')).toHaveCount(0)
    await button('All').click()
    await page.getByRole('checkbox', { name: /Select GET fetch · HTTP 503/ }).click()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({
        path: join(process.env.FACTORY_EVIDENCE, 'browser-team-selection.png'),
      })
    await button('Draft in #engineering').click()
    await expect(draft).toHaveText(/@Tester @Reviewer[\s\S]*HTTP 503/)
    await expect(draft).not.toHaveText(/PRIVATE_|Console warning|Existing review note|127\.0\.0\.1/)
    await draft.press('ControlOrMeta+End')
    await draft.press('Shift+Enter')
    await page.keyboard.insertText('Cart still reported success.')
    await expect(draft).toHaveText(
      /^@Tester @Reviewer[\s\S]*HTTP 503\s+Cart still reported success\.$/,
    )
    expect(turns).toHaveLength(0)
    await expect(button('Ask both')).toBeVisible()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'browser-team-draft.png') })
    await button('Ask both').click()
    await expect(
      page.locator('[data-chat-receipt^="discussion-"] p').filter({ hasText: /^Factory ready$/ }),
    ).toHaveCount(2, {
      timeout: 18000,
    })
    expect(turns).toHaveLength(2)
    expect(turns[0].session.handoff.channel).toBe('engineering')
    expect(turns[1].session.handoff.discussion).toBe(turns[0].session.handoff.discussion)
    expect(turns[1].prompt).toContain('Tester: **Factory** ready')
    for (const turn of turns) {
      expect(turn.browser).toBeUndefined()
      expect(turn.access).toBe('read-only')
      expect(turn.prompt).toContain('HTTP 503')
      expect(turn.prompt).not.toMatch(/PRIVATE_|Console warning|Existing review note/)
    }
  } finally {
    site.closeAllConnections()
    site.close()
  }
})
