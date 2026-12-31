import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import { join } from 'node:path'

test('floor loads without transcript tooling and caches only fingerprinted app assets', async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => localStorage.setItem('factory.skipWelcome', '1'))
  const shell = await page.goto('/')
  await expect(page.locator('.floor.ready')).toBeVisible({ timeout: 25000 })
  expect(shell?.headers()['cache-control']).toBe('no-store')
  const scripts = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((entry): entry is PerformanceResourceTiming => entry.name.endsWith('.js'))
      .map((entry) => ({ url: entry.name, bytes: entry.decodedBodySize })),
  )
  const files = scripts.map((s) => new URL(s.url).pathname)
  expect(files.some((f) => f.startsWith('/assets/Scene-'))).toBeTruthy()
  expect(
    files.filter((f) =>
      /^\/assets\/(?:message|conversation|Inspector|Team|Goals|highlights|langs-bundle-full)-/.test(
        f,
      ),
    ),
  ).toEqual([])
  const bytes = scripts.reduce((sum, s) => sum + s.bytes, 0)
  test.info().annotations.push({
    type: 'Startup JS',
    description: bytes + ' bytes across ' + scripts.length + ' scripts',
  })
  if (process.env.FACTORY_EVIDENCE) console.log('Startup scripts', bytes, scripts.length)
  expect(bytes).toBeGreaterThan(0)
  expect(bytes).toBeLessThan(2250000)
  expect(scripts.length).toBeLessThan(45)
  const script = await page.request.get(scripts[0].url)
  expect(script.headers()['cache-control']).toMatch(/private, .*immutable/)
  const missing = await page.request.get('/assets/gone-12345678.js')
  expect(missing.status()).toBe(404)
  expect(missing.headers()['cache-control']).toBe('no-store')
  const state = await page.request.post('/api/state', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: {},
  })
  expect(state.ok()).toBeTruthy()
  expect(state.headers()['cache-control']).toBe('no-store')
})

test('a missing view bundle leaves other views usable and allows recovery after reload', async ({
  page,
}) => {
  await page.route('**/assets/Team-*.js', (route) => route.abort())
  await page.goto('/')
  const team = page.getByTitle('Team', { exact: true })
  await team.click()
  const failure = page.getByRole('alert').filter({ hasText: 'Couldn’t open Team' })
  await expect(failure).toBeVisible()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'missing-bundle.png') })
  await page.getByTitle('Browser', { exact: true }).click()
  await expect(page.getByLabel('Local address')).toBeVisible()
  await team.click()
  await expect(failure).toBeVisible()
  await page.unroute('**/assets/Team-*.js')
  await page.getByRole('button', { name: 'Reload Factory' }).click()
  await expect(page.locator('.floor')).toBeVisible({ timeout: 15000 })
  await team.click()
  await expect(page.getByLabel('Team message')).toBeVisible()
})
