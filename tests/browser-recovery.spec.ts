import { expect } from '@playwright/test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { test } from './fixtures/workspace'

test('a rejected browser input remains visible through an outage until an explicit retry', async ({
  page,
}) => {
  const app = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end(`<!doctype html><title>Orders</title>
      <style>body{background:#14141a;color:white;font:16px system-ui;display:grid;place-content:center;min-height:90vh}
      button{font:inherit;background:#bfb0ff;border:0;border-radius:8px;padding:12px}</style>
      <h1>Order review</h1><button autofocus onclick="document.title='Orders checked '+(++checks)">Check totals</button>
      <script>let checks=0</script>`)
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  try {
    const address = app.address()
    if (!address || typeof address === 'string') throw Error('Missing local preview port.')
    let inputs = 0,
      outage = false
    // Only inject the two failed requests. Initial navigation, subsequent
    // polls and the operator's retry use the real isolated Chromium preview.
    await page.route('**/api/browser', (route) => {
      const { action } = route.request().postDataJSON()
      if (action === 'input' && ++inputs === 1) {
        outage = true
        return route.fulfill({ status: 400, json: { error: 'Input was rejected' } })
      }
      if (action === 'status' && outage)
        return route.fulfill({ status: 503, json: { error: 'Preview offline.' } })
      return route.continue()
    })
    await page.goto('/')
    await page.getByTitle('Browser', { exact: true }).click()
    const url = page.getByLabel('Local address')
    await url.fill('http://127.0.0.1:' + address.port)
    await url.press('Enter')
    const preview = page.getByLabel('Interactive local preview')
    await expect(preview).toBeVisible({ timeout: 18000 })
    await preview.press('Enter')
    const alert = page.locator('.preview-app [role=alert]')
    await expect(alert).toContainText('Input was rejected')
    await expect(alert).toContainText('Preview offline.')
    outage = false
    await expect(alert).not.toContainText('Preview offline.')
    await expect(alert).toContainText('Input was rejected')
    await expect(alert).toContainText('Input was not replayed')
    expect(inputs).toBe(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'preview-recovery.png') })
    await preview.press('Enter')
    await expect(page.getByText('Orders checked 1', { exact: true })).toBeVisible()
    await expect(alert).toHaveCount(0)
    await page.getByRole('button', { name: 'Browser activity' }).click()
    const trace = page.getByRole('list', { name: 'Recent browser actions' })
    await expect(trace).toContainText('You · press Enter')
    await expect(trace.getByRole('listitem')).toHaveCount(2)
    expect(inputs).toBe(2)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'preview-activity.png') })
    await expect(
      page.getByRole('button', { name: 'Browser activity' }),
    ).toHaveAccessibleDescription(/You control the preview.*press Enter/)
    await page.setViewportSize({ width: 320, height: 720 })
    const tab = page.getByRole('button', { name: 'Send Tab' })
    await tab.focus()
    await tab.press('Enter')
    await expect(preview).toBeFocused()
    await expect(trace).toContainText('You · press Tab')
    await preview.press('Tab')
    await expect(preview).not.toBeFocused()
    await expect(trace).toHaveAttribute('tabindex', '0')
    await url.fill('http://localhost:4000/next')
    await page.waitForResponse(
      (r) => r.url().endsWith('/api/browser') && r.request().postDataJSON().action === 'status',
    )
    await expect(url).toHaveValue('http://localhost:4000/next')
    await url.press('Escape')
    await expect(url).toHaveValue('http://127.0.0.1:' + address.port + '/')
    expect(
      await page.locator('.preview-app').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'preview-320.png') })
    await page.getByLabel('Close preview').click()
    await expect(preview).toHaveCount(0)
  } finally {
    app.closeAllConnections()
    app.close()
  }
})

test('an obsolete browser grant cannot start a turn and refresh preserves the draft', async ({
  page,
}) => {
  const app = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end(
      '<title>Cart preview</title><style>body{background:#15151a;color:white;font:48px system-ui;display:grid;place-content:center;height:90vh}button{font:inherit;padding:24px}</style><button>Empty cart</button>',
    )
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  try {
    const address = app.address()
    if (!address || typeof address === 'string') throw Error('Missing local preview port.')
    await page.goto('/')
    await page.getByTitle('Browser', { exact: true }).click()
    const url = page.getByLabel('Local address')
    await url.fill('http://127.0.0.1:' + address.port)
    await url.press('Enter')
    await page.getByRole('button', { name: 'Ask Codex' }).click({ timeout: 18000 })
    const draft = page.getByLabel('Instructions', { exact: true })
    await draft.fill('Read the cart without changing it.')
    const start = page.getByRole('button', { name: 'Run with Codex' })
    let attempts = 0
    await page.route('**/api/start', (route) => {
      const body = route.request().postDataJSON()
      // Only the ownership token is stale. The server must reject the
      // original attempt even though the preview itself is still open.
      if (++attempts === 1) body.browser.controlId = crypto.randomUUID()
      return route.continue({ postData: JSON.stringify(body) })
    })
    await start.click()
    await expect(page.getByText(/Preview control changed/)).toBeVisible()
    await page.getByRole('button', { name: 'Refresh preview' }).click()
    await expect(page.getByRole('img', { name: 'Refreshed browser preview' })).toBeVisible()
    const enlarge = page.getByRole('button', { name: 'Enlarge refreshed preview' })
    await enlarge.click()
    await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(enlarge).toBeFocused()
    await expect(draft).toHaveValue('Read the cart without changing it.')
    expect(attempts).toBe(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'preview-refreshed.png') })
    await start.click()
    await expect(page.locator('.inspector')).toBeVisible()
    expect(attempts).toBe(2)
  } finally {
    app.closeAllConnections()
    app.close()
  }
})

test('browser diagnostics separate script and network failures without exposing page messages', async ({
  page,
}) => {
  const app = createServer((req, res) => {
    if (req.url?.startsWith('/status')) {
      res.writeHead(503)
      res.end('PRIVATE_RESPONSE')
      return
    }
    res.setHeader('Content-Type', 'text/html')
    res.end(`<title>Orders</title><body style="background:#171720;color:white;padding:32px;font:18px system-ui"><h1>Order review</h1>Inventory unavailable<script>
 console.warn('PRIVATE_LOG')
 fetch('/status?token=PRIVATE_URL').then(()=>{throw new TypeError('PRIVATE_EXCEPTION')})
 </script></body>`)
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  try {
    const addr = app.address()
    if (!addr || typeof addr === 'string') throw Error()
    await page.goto('/')
    await page.getByTitle('Browser', { exact: true }).click()
    const input = page.getByLabel('Local address')
    await input.fill('http://127.0.0.1:' + addr.port)
    await input.press('Enter')
    const issues = page.getByRole('list', { name: 'Recent browser issues' })
    await page.getByRole('button', { name: 'Browser diagnostics' }).click({ timeout: 18000 })
    await expect(issues).toContainText('HTTP 503')
    await expect(issues).toContainText('Uncaught TypeError')
    await expect(issues).toContainText('Console warning')
    await expect(issues).not.toContainText('PRIVATE_')
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'browser-issues.png') })
    await page.getByRole('button', { name: 'Network', exact: true }).click()
    await expect(issues).toContainText('HTTP 503')
    await expect(issues).not.toContainText('TypeError')
    await page.getByRole('button', { name: 'Exceptions', exact: true }).click()
    await expect(issues).toContainText('TypeError')
    await expect(issues).not.toContainText('HTTP 503')
    await page.getByLabel('Close preview').click()
    await expect(issues).toHaveCount(0)
  } finally {
    app.closeAllConnections()
    app.close()
  }
})
