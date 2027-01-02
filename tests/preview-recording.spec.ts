import { openView } from './fixtures/openView'
import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'

test('record, replay and save only the isolated preview, then discard and record again', async ({
  page,
}) => {
  const app = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(
      `<title>Checkout</title><body style="background:#451121;color:white;display:grid;place-content:center;height:94vh;font:20px system-ui"><h1>Order total · $200</h1><button style="font:inherit;border:none;border-radius:10px;padding:12px;background:#fff;color:#241f2d" autofocus onclick="document.body.style.background='#114532';document.title='Applied';document.querySelector('h1').textContent='Order total · $150'">Apply $50</button>`,
    )
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  try {
    const address = app.address()
    if (!address || typeof address === 'string') throw Error('No port.')
    await page.goto('/')
    await openView(page, 'Browser')
    const url = page.getByLabel('Local address')
    await url.fill('http://127.0.0.1:' + address.port)
    await url.press('Enter')
    const preview = page.getByLabel('Interactive local preview')
    await expect(preview).toBeVisible({ timeout: 18000 })
    const record = page.getByRole('button', { name: 'Record', exact: true })
    await record.click()
    const stop = page.getByRole('button', { name: /Stop ·/ })
    await expect(stop).toHaveText(/0:01/)
    await preview.press('Enter')
    await expect(page.getByText('Applied', { exact: true })).toBeVisible()
    await expect(stop).toHaveText(/0:0[3-9]/)
    await stop.click()
    await page.getByRole('button', { name: 'Review clip' }).click()
    const video = page.getByLabel('Recorded browser preview')
    const colors = await video.evaluate(async (el: HTMLVideoElement) => {
      const ctx = document.createElement('canvas').getContext('2d')!
      const seen = new Set<string>()
      const ended = new Promise<void>((resolve, reject) => {
        el.onended = () => resolve()
        el.onerror = () => reject(Error('Playback failed'))
        el.ontimeupdate = () => {
          ctx.drawImage(el, 0, 0)
          const [r, g] = ctx.getImageData(20, 20, 1, 1).data
          if (r > g + 20) seen.add('before')
          if (g > r + 20) seen.add('after')
        }
      })
      await el.play()
      await ended
      return [el.videoWidth, el.videoHeight, ...seen]
    })
    expect(colors).toEqual([1280, 800, 'before', 'after'])
    const download = page.waitForEvent('download')
    await page.getByRole('link', { name: /Save WebM/ }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('factory-preview.webm')
    expect(await file.failure()).toBeNull()
    if (process.env.FACTORY_EVIDENCE) {
      await file.saveAs(join(process.env.FACTORY_EVIDENCE, 'browser-demo.webm'))
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'browser-recording.png') })
    }
    await page.keyboard.press('Escape')
    const discard = page.getByRole('button', { name: 'Discard recording' })
    await discard.click()
    await record.click()
    await expect(stop).toBeVisible()
    await discard.click()
    await expect(record).toBeVisible()
    await record.click()
    await expect(stop).toHaveText(/0:01/)
    await page.getByTitle('Use mobile size').click()
    await expect(page.getByRole('button', { name: 'Review clip' })).toBeVisible()
    await page.getByRole('button', { name: 'Close preview' }).click()
    await expect(page.getByRole('button', { name: 'Review clip' })).toHaveCount(0)
    await expect(preview).toHaveCount(0)
  } finally {
    app.close()
  }
})
