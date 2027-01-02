import { openView } from './fixtures/openView'
import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'

test.use({ withArtifact: true })

test('Browser attaches a played clip to one delivery and survives a lost acknowledgement', async ({
  page,
}) => {
  const app = createServer((_, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(
      `<title>Shop</title><body style="background:#161820;color:white;display:grid;place-content:center;height:90vh;font:18px system-ui"><h1>Checkout · $200</h1><button autofocus style="font:inherit;padding:14px;color:white;background:#573bc3;border:0;border-radius:8px" onclick="document.title='Applied';document.querySelector('h1').textContent='Checkout · $150';this.textContent='Discount applied';this.style.background='#167152'">Apply $50 discount</button>`,
    )
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  try {
    const address = app.address()
    if (!address || typeof address === 'string') throw Error()
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    const goals = () => page.getByTitle('Goals', { exact: true }).click()
    await page.goto('/')
    await goals()
    await click('New goal')
    await page.getByLabel('Goal title').fill('Verify cart boundaries')
    await page.getByLabel('Desired result').fill('Exercise a $50 discount on the checkout page')
    await page
      .getByLabel('Success criteria')
      .fill('Initial price is $200\nDiscount reduces the total to $150')
    await page.getByRole('button', { name: 'Delivery options' }).click()
    await expect(page.getByLabel('Team pipeline')).toHaveText('Automatic review')
    await page.getByRole('switch', { name: 'Review visual proof' }).click()
    await click('Start goal')
    await expect(page.getByRole('button', { name: 'Review delivery', exact: true })).toBeVisible({
      timeout: 32000,
    })
    await openView(page, 'Browser')
    const url = page.getByLabel('Local address')
    await url.fill('http://127.0.0.1:' + address.port)
    await url.press('Enter')
    const preview = page.getByLabel('Interactive local preview')
    await expect(preview).toBeVisible({ timeout: 18000 })
    await click('Record')
    const stop = page.getByRole('button', { name: /Stop ·/ })
    await expect(stop).toHaveText(/0:01/)
    await preview.press('Enter')
    await expect(page.getByText('Applied', { exact: true })).toBeVisible()
    await expect(stop).toHaveText(/0:0[3-9]/)
    await stop.click()
    await click('Review clip')
    const video = page.getByLabel('Recorded browser preview')
    await expect(page.getByRole('button', { name: 'Attach to review' })).toHaveCount(0)
    await video.evaluate(async (el: HTMLVideoElement) => {
      await el.play()
      await new Promise<void>((resolve) => (el.onended = () => resolve()))
    })
    let uploads = 0
    await page.route('**/api/review-clips', async (route) => {
      if (!route.request().postDataJSON().base64) return route.continue()
      uploads++
      const res = await route.fetch()
      expect(res.ok()).toBeTruthy()
      const result = await res.json()
      expect(result).toHaveLength(1)
      if (uploads === 1) return route.abort()
      await route.fulfill({ response: res })
    })
    await click('Attach to review')
    const destination = page.getByRole('button', { name: /Verify cart boundaries.*Cycle 2/ })
    await expect(destination).toBeVisible()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'browser-to-review.png') })
    await destination.click()
    await expect(destination).toContainText('Retry')
    await expect(video).toBeVisible()
    await destination.click()
    const desk = page.locator('.delivery')
    const clip = desk.getByRole('button', { name: /Operator clip 1.webm/ })
    await expect(clip).toBeVisible()
    expect(uploads).toBe(2)
    await expect(desk.getByRole('button', { name: 'Approve delivery' })).toBeDisabled()
    await clip.click()
    const playback = page.getByRole('dialog').locator('video')
    const frames = await playback.evaluate(async (el: HTMLVideoElement) => {
      const canvas = document.createElement('canvas')
      canvas.width = 160
      canvas.height = 100
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      const seen = new Set<string>()
      function sample() {
        ctx.drawImage(el, 0, 0, 160, 100)
        const pixels = ctx.getImageData(0, 0, 160, 100).data
        let purple = 0,
          green = 0
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i],
            g = pixels[i + 1],
            b = pixels[i + 2]
          if (b > r + 60 && b > g + 70) purple++
          if (g > r + 50 && g > b + 10) green++
        }
        if (purple > 40) seen.add('before')
        if (green > 40) seen.add('after')
      }
      el.ontimeupdate = sample
      const ended = new Promise<void>((resolve) => (el.onended = () => resolve()))
      await el.play()
      await ended
      sample()
      return [el.videoWidth, el.videoHeight, ...seen]
    })
    expect(frames).toEqual([1280, 800, 'before', 'after'])
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'browser-played.png') })
    await click('Verify checks with this clip')
    await page.getByRole('checkbox', { name: /Initial price/ }).click()
    await page.getByRole('checkbox', { name: /Discount reduces/ }).click()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'browser-verify.png') })
    expect(
      await playback.evaluate((el: HTMLVideoElement) => [el.videoWidth, el.videoHeight, el.ended]),
    ).toEqual([1280, 800, true])
    await click('Verify 2 checks')
    await expect(desk).toContainText('2/2 verified')
    await click('Approve delivery')
    await page.reload()
    await goals()
    await click('View delivery record')
    await expect(desk).toContainText('2/2 verified')
    await expect(clip).toHaveCount(1)
  } finally {
    app.close()
  }
})
