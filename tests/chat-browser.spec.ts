import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
import { createServer } from 'node:http'
import { once } from 'node:events'

test('attach a local app from chat, annotate a region and grant just one resumed turn', async ({
  page,
}) => {
  const app = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end(
      '<title>Counter</title><style>body{background:#16171b}button{padding:68px 90px;border-radius:12px;background:#c7c0ff}</style><button onclick="this.textContent=42;document.title=\'Count 42\'">Increment</button>',
    )
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  try {
    const addr = app.address()
    if (!addr || typeof addr === 'string') throw Error()
    const url = 'http://127.0.0.1:' + addr.port
    const requests: { id?: string; browser?: unknown; prompt: string; requestId: string }[] = []
    page.on('request', (req) => {
      if (req.url().endsWith('/api/start')) requests.push(req.postDataJSON())
    })
    await page.goto('/')
    await page.getByLabel('New session', { exact: true }).first().click()
    await page.getByLabel('Session title').fill('Inspect counter')
    await page.getByLabel('Instructions', { exact: true }).fill('Review the local counter')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('Run with Codex').click()
    const status = page.locator('.inspector .status')
    await expect(status).toHaveText('In review', { timeout: 15000 })
    const message = page.getByLabel('Message', { exact: true })
    await message.fill('@Browser ' + url + ' Browser handoff fixture')
    await expect(button('Send to Codex')).toBeDisabled()
    await button('Open & attach').click()
    await expect(button('Detach browser')).toBeVisible({ timeout: 18000 })
    await expect(page.getByLabel('Interactive local preview')).toBeVisible()
    await button('Annotate').click()
    const surface = page.locator('.preview-markup')
    const rect = (await surface.boundingBox())!
    await page.mouse.move(rect.x + 6, rect.y + 8)
    await page.mouse.down()
    await page.mouse.move(rect.x + 100, rect.y + 75)
    await page.mouse.up()
    await page.getByLabel('Browser comment', { exact: true }).fill('Increment once')
    await button('Save comment').click()
    await expect(page.locator('.preview-marker')).toHaveCount(1)
    await page.getByTitle('reload', { exact: true }).click()
    await expect(button('Place comment 1')).toBeVisible()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/chat-reposition.png' })
    await expect(button('Send to Codex')).toBeDisabled()
    await expect(page.locator('.preview-marker')).toHaveCount(0)
    await button('Hide browser').click()
    await expect(button('Send to Codex')).toBeDisabled()
    await button('Open browser beside chat').click()
    await button('Place comment 1').click()
    await surface.click({ position: { x: 27, y: 23 } })
    await expect(page.getByLabel('Browser comment', { exact: true })).toHaveValue('Increment once')
    await button('Cancel').click()
    await expect(button('Send to Codex')).toBeDisabled()
    await button('Place comment 1').click()
    await surface.click({ position: { x: 32, y: 18 } })
    await button('Save comment').click()
    await expect(button('Send to Codex')).toBeEnabled()
    expect(requests).toHaveLength(1)
    await button('Hide browser').click()
    await expect(message).toHaveValue(/Browser handoff/)
    await button('Open browser beside chat').click()
    await expect(page.locator('.preview-marker')).toHaveCount(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/chat-markup.png' })
    await button('Send to Codex').click()
    await expect(page.locator('.preview-row')).toContainText('Count 42', { timeout: 14000 })
    await expect(status).toHaveText('In review')
    await expect(button('Detach browser')).toHaveCount(0)
    await expect(button('Browser activity')).toContainText('You control the preview')
    await expect(page.locator('.inspector .by')).toHaveCount(0)
    expect(requests[1].id).toBe(requests[0].requestId)
    expect(requests[1].browser).toBeTruthy()
    expect(requests[1].prompt).toContain('Increment once')
    let release!: () => void
    const delayed = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(
      '**/api/start',
      async (route) => {
        await delayed
        await route.continue()
      },
      { times: 1 },
    )
    await message.fill('Summarize the result.')
    await button('Send to Codex').click()
    await expect.poll(() => requests.length).toBe(3)
    await message.fill('Now check the keyboard flow.')
    release()
    expect(requests[2].id).toBe(requests[1].requestId)
    expect(requests[2].browser).toBeUndefined()
    await expect(button('Send to Codex')).toBeEnabled({ timeout: 15000 })
    await expect(message).toHaveValue('Now check the keyboard flow.')
    await expect(status).toHaveText('In review')
  } finally {
    app.close()
  }
})

test('a new chat can select a browser without changing its file permissions', async ({ page }) => {
  const app = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end('<title>Invoice</title><main>Subtotal</main>')
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  try {
    const addr = app.address()
    if (!addr || typeof addr === 'string') throw Error()
    const url = 'http://127.0.0.1:' + addr.port + '/'
    await page.goto('/')
    await page.getByLabel('New session', { exact: true }).first().click()
    await page.getByLabel('Session title').fill('Preview invoice')
    await page
      .getByLabel('Instructions', { exact: true })
      .fill('@Browser ' + url + ' Check the subtotal.')
    const run = page.getByRole('button', { name: 'Run with Codex' })
    await expect(run).toBeDisabled()
    await page.getByRole('button', { name: 'Open & attach' }).click()
    await expect(run).toBeEnabled({ timeout: 16000 })
    const request = page.waitForRequest((r) => r.url().endsWith('/api/start'))
    await run.click()
    const payload = (await request).postDataJSON()
    expect(payload.access).toBe('read-only')
    expect(payload.browser.frame.url).toBe(url)
    await expect(page.getByLabel('Interactive local preview')).toBeVisible()
    await expect(page.locator('.inspector .status')).toHaveText('In review', { timeout: 15000 })
    await expect(page.locator('.inspector .by')).toHaveCount(0)
    await expect(page.locator('.composer-profile')).not.toContainText('Codex')
  } finally {
    app.close()
  }
})
