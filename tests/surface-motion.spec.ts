import { openView } from './fixtures/openView'
import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
import { initialTasks } from '../src/tasks/data'

for (const reduced of [false, true]) {
  test(
    'new messages animate once and history stays settled · ' + (reduced ? 'reduced' : 'full'),
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
      await page.addInitScript(() => {
        const animate = Element.prototype.animate
        Element.prototype.animate = function (...args) {
          if (this.matches('article[data-message-id]'))
            document.documentElement.dataset.arrivals = String(
              Number(document.documentElement.dataset.arrivals || 0) + 1,
            )
          return animate.apply(this, args)
        }
      })
      await page.goto('/')
      await openView(page, 'Factory floor')
      const team = page.getByTitle('Team', { exact: true })
      await team.click()
      const field = page.getByLabel('Team message', { exact: true })
      for (const body of ['First observation', 'Second observation']) {
        await field.fill(body)
        await page.getByRole('button', { name: 'Post', exact: true }).click()
        await expect(field).toHaveText('')
      }
      await expect(page.locator('article[data-message-id]')).toHaveCount(2)
      const count = () => page.locator('html').getAttribute('data-arrivals')
      expect(await count()).toBe(reduced ? null : '1')
      await page.getByTitle('Sessions', { exact: true }).click()
      await team.click()
      await expect(page.locator('article[data-message-id]')).toHaveCount(2)
      expect(await count()).toBe(reduced ? null : '1')
    },
  )
}
test('animated phase focus returns to a working overview across skin changes', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120000)
  page.setDefaultTimeout(18000)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1320, height: 850 })
  const response = await page.request.post('/api/state', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: { key: 'tasks', value: initialTasks },
  })
  expect(response.ok()).toBeTruthy()
  const assets = new Set<string>()
  const failures: string[] = []
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (/\.(glb|hdr)$/.test(url.pathname)) {
      if (!response.ok() || url.origin !== new URL(baseURL!).origin) failures.push(url.href)
      assets.add(url.pathname)
    }
  })
  page.on('console', (message) => {
    if (/Bundled studio asset unavailable|Shader Error|VALIDATE_STATUS/i.test(message.text()))
      failures.push(message.text())
  })
  await page.addInitScript(() => localStorage.setItem('factory.skipWelcome', '1'))
  await page.goto('/')
  await openView(page, 'Factory floor')
  const ready = () => expect(page.locator('.floor.ready')).toBeVisible({ timeout: 25000 })
  await ready()
  expect(failures).toEqual([])
  expect(assets.size).toBe(2)
  expect([...assets].sort().join(' ')).toMatch(/potted_plant_04.*studio-/)
  const camera = page.locator('.camera')
  await page.getByTitle('Zoom into Engineering').click()
  await page.getByRole('button', { name: 'View work', exact: true }).click()
  await expect(camera).toContainText('416%', { timeout: 12000 })
  await page.getByTitle('Pause scene').press('Enter')
  const stream = page.getByTitle('Session stream', { exact: true })
  await expect(stream).toBeVisible()
  if ((await stream.getAttribute('aria-expanded')) === 'false') await stream.click()
  await expect(page.locator('.phase-stream .log')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('.speech')).toBeVisible()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/animated-focus.png' })
  await page.keyboard.press('Escape')
  await expect(camera).toContainText('100%', { timeout: 12000 })
  for (const name of ['Kitchen', 'Studio', 'Office', 'Factory']) {
    await page.getByTitle(name, { exact: true }).click()
    await ready()
    await expect(page.locator('.floor-labels button:visible')).toHaveCount(6)
  }
  await page.getByTitle('Animate scene').click()
  await page.getByTitle('Zoom into QA lab').click()
  await page.getByRole('button', { name: 'View work', exact: true }).click()
  await expect(camera).toContainText('416%', { timeout: 12000 })
  await page.getByTitle('Recenter camera').press('Enter')
  await expect(camera).toContainText('100%', { timeout: 12000 })
  expect(failures).toEqual([])
})
