import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import { join } from 'node:path'

test('chat loads without 3D or transcript tooling and caches only fingerprinted app assets', async ({
  page,
  baseURL,
}) => {
  const shell = await page.goto('/')
  await expect(page.getByLabel('Team message', { exact: true })).toBeVisible({ timeout: 25000 })
  expect(shell?.headers()['cache-control']).toBe('no-store')
  const scripts = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((entry): entry is PerformanceResourceTiming => entry.name.endsWith('.js'))
      .map((entry) => ({ url: entry.name, bytes: entry.decodedBodySize })),
  )
  const files = scripts.map((s) => new URL(s.url).pathname)
  expect(files.some((f) => f.startsWith('/assets/Team-'))).toBeTruthy()
  // Chat uses the shared Conversation scroll container immediately.
  // Formatting, review and goal authoring still belong behind user actions.
  expect(
    files.filter((f) =>
      /^\/assets\/(?:message|RichMessage|BuilderReview|GoalComposer|Inspector|Scene|Goals|highlights|langs-bundle-full)-/.test(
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
  const failure = page.getByRole('alert').filter({ hasText: 'Couldn’t open Team' })
  await expect(failure).toBeVisible()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'missing-bundle.png') })
  await page.getByRole('button', { name: 'Views', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Browser', exact: true }).click()
  await expect(page.getByLabel('Local address')).toBeVisible()
  await team.click()
  await expect(failure).toBeVisible()
  await page.unroute('**/assets/Team-*.js')
  await page.getByRole('button', { name: 'Reload Factory' }).click()
  await expect(page.getByLabel('Team message', { exact: true })).toBeVisible()
})

test('chat favorites stay unique and workspace search opens channels and people', async ({
  page,
}) => {
  await page.goto('/')
  const sidebar = page.locator('.team-channels')
  const room = page.locator('.team-location h3')
  await expect(room).toHaveText('#general')
  const general = sidebar.getByRole('button', { name: 'general', exact: true })
  await page.getByTitle('Add to favorites').click()
  await expect(sidebar.getByText('Favorites', { exact: true })).toBeVisible()
  await expect(general).toHaveCount(1)
  await page.reload()
  await expect(page.getByTitle('Remove from favorites')).toBeVisible()
  await expect(general).toHaveCount(1)
  await page.getByTitle('View pinned messages').click()
  await expect(page.getByTitle('View pinned messages')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Messages', exact: true }).click()
  const member = sidebar.locator('[data-profile-id]').first()
  const name = (await member.getAttribute('title'))!.slice('Message '.length)
  const members = page.getByTitle('Project members')
  await expect(members).toBeVisible()
  const count = Number(await members.innerText())
  await expect(members).toHaveAccessibleName(
    count + (count === 1 ? ' project member' : ' project members'),
  )
  await members.click()
  await expect(page.locator('.room-members .room-member')).toHaveCount(count)
  await expect(
    page
      .getByRole('button', { name: 'View profile for ' + name, exact: true })
      .filter({ visible: true })
      .last(),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  const command = page.getByPlaceholder('Search sessions and pages…')
  await page.keyboard.press('Control+k')
  await command.fill('#engineering')
  await expect(page.getByRole('option', { name: 'New session' })).toHaveCount(0)
  await command.press('Enter')
  await expect(room).toHaveText('#engineering')
  await page.keyboard.press('Meta+k')
  await command.fill('@' + name)
  await command.press('Enter')
  await expect(room).toHaveText(name)
  await expect(page.getByTitle('Project members')).toHaveCount(0)
  await page.getByTitle('Add to favorites').click()
  await expect(sidebar.getByTitle('Message ' + name, { exact: true })).toHaveCount(1)
  await page.getByTitle('Remove from favorites').click()
  await general.click()
  await page.getByTitle('Remove from favorites').click()
  await expect(sidebar.getByText('Favorites', { exact: true })).toHaveCount(0)
})
