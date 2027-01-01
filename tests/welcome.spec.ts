import { expect, type Page } from '@playwright/test'
import { join, resolve } from 'node:path'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { startFactory } from '../server/service'
import { test } from './fixtures/workspace'

async function openWelcome(page: Page) {
  await page.getByRole('button', { name: 'Views', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Welcome', exact: true }).click()
}

test('chat startup connects Views to Welcome, the live checkout and picker', async ({
  page,
  baseURL,
}) => {
  const info = await page.request.post('/api/info', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: {},
  })
  const { cwd } = await info.json()
  await page.goto('/')
  await openWelcome(page)
  const welcome = page.locator('.welcome')
  await expect(welcome.getByRole('heading', { name: 'Software Factory' })).toBeVisible()
  await expect(welcome.getByTitle(cwd)).toContainText('Current')
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 900 })
    expect(await welcome.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({
        path: join(process.env.FACTORY_EVIDENCE, 'welcome-' + width + '.png'),
      })
  }
  await welcome.getByRole('button', { name: 'Open checkout…' }).press('Enter')
  const picker = page.getByRole('dialog', { name: 'Projects & worktrees' })
  await expect(picker.getByTitle(cwd)).toBeEnabled()
  await page.keyboard.press('Escape')
  await welcome.getByRole('button', { name: 'Open Team chat' }).press('Enter')
  await expect(page.getByLabel('Team message', { exact: true })).toBeVisible()
})

test('pinned sessions bypass Welcome, and the startup preference can be reversed', async ({
  page,
}) => {
  await page.goto('/')
  const chat = page.getByLabel('Team message', { exact: true })
  await expect(chat).toBeVisible()
  await openWelcome(page)
  const check = page.getByLabel('Show welcome on startup')
  await expect(check).not.toBeChecked()
  await check.check()
  await page.reload()
  await expect(chat).toBeVisible()
  await openWelcome(page)
  await check.uncheck()
  await page.goto('/')
  await expect(chat).toBeVisible()
  await openWelcome(page)
  await check.check()
  await page.goto('/')
  await expect(check).toBeChecked()
  await page.getByRole('button', { name: 'Open Factory floor' }).click()
  await expect(page.locator('.floor')).toBeVisible({ timeout: 15000 })
})

test('checkout list failures can be retried without leaving Welcome', async ({ page }) => {
  await page.route('**/api/projects', (route) =>
    route.fulfill({ status: 503, json: { error: 'List unavailable' } }),
  )
  await page.goto('/')
  await openWelcome(page)
  const welcome = page.locator('.welcome')
  await expect(welcome.getByRole('alert')).toHaveText('List unavailable')
  await page.unroute('**/api/projects')
  await welcome.getByRole('button', { name: 'Retry' }).click()
  await expect(welcome.getByText('Current', { exact: true })).toBeVisible()
})

test('only live recent checkouts are offered and a cancelled switch cannot hijack Team', async ({
  page,
}) => {
  await page.goto('/')
  await openWelcome(page)
  await expect(page.locator('.welcome-checkout')).toBeVisible()
  const root = new URLSearchParams(new URL(page.url()).hash.slice(1)).get('root')
  await page.evaluate(
    (pin) =>
      localStorage.setItem('factory.recentCheckouts.' + pin, JSON.stringify(['deleted', 'b', 'b'])),
    root,
  )
  await page.route('**/api/projects', (route) =>
    route.fulfill({
      json: {
        selected: 'root',
        choices: ['a', 'b', 'root'].map((id) => ({
          name: id,
          id,
          path: '/sample/' + id,
          main: true,
          root: id === 'root',
        })),
      },
    }),
  )
  await page.goto('/')
  await openWelcome(page)
  const rows = page.locator('.welcome-checkout')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(1)).toHaveAttribute('title', '/sample/b')
  await expect(rows.nth(1)).toContainText('Recent')
  const destination = page.waitForRequest(
    (req) => req.url().endsWith('/api/info') && req.headers()['x-factory-workspace'] === 'b',
  )
  let resume!: () => void
  const pending = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/api/info', async (route) => {
    if (route.request().headers()['x-factory-workspace'] !== 'b') return route.continue()
    await pending
    await route.fulfill({ json: {} })
  })
  await rows.nth(1).click()
  await destination
  await expect(rows.nth(2)).toBeDisabled()
  await page.getByRole('button', { name: 'Open Team chat' }).click()
  await expect(page.getByLabel('Team message', { exact: true })).toBeVisible()
  const resumed = page.waitForResponse(
    (res) => res.request().headers()['x-factory-workspace'] === 'b',
  )
  resume()
  await (await resumed).finished()
  await expect(page).toHaveTitle('Team · Software Factory')
  expect(page.url()).not.toContain('workspace=b')
})

test('checkout rows open the selected Team once and ordinary picker switches keep their destination', async ({
  browser,
  rendererDir,
}) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'factory-welcome-')))
  const child = join(directory, 'booking')
  const { FACTORY_DB, FACTORY_PROJECTS } = process.env
  const page = await browser.newPage()
  let server: Awaited<ReturnType<typeof startFactory>> | undefined
  try {
    process.env.FACTORY_DB = ':memory:'
    process.env.FACTORY_PROJECTS = ''
    await mkdir(child)
    await writeFile(join(child, 'package.json'), '{}')
    server = await startFactory(directory, 0, rendererDir, resolve('tests/fixtures/codex'))
    await page.goto(server.url)
    await openWelcome(page)
    const welcome = page.locator('.welcome')
    await welcome.getByTitle(directory, { exact: true }).click()
    await expect(page.getByLabel('Team message', { exact: true })).toBeVisible()
    await openWelcome(page)
    await welcome.getByTitle(child).click()
    await expect(page.getByLabel('Team message', { exact: true })).toBeVisible()
    await expect(page).toHaveURL(/workspace=[a-f0-9]{24}/)
    expect(page.url()).not.toContain('team=')
    await openWelcome(page)
    await expect(welcome.getByTitle(child)).toContainText('Current')
    await expect(welcome.locator('.welcome-intro')).toContainText('booking')
    await welcome.getByRole('button', { name: 'Open checkout…' }).click()
    await page
      .getByRole('dialog', { name: 'Projects & worktrees' })
      .getByTitle(directory, { exact: true })
      .click()
    await expect(page.getByLabel('Team message', { exact: true })).toBeVisible()
    expect(page.url()).not.toContain('workspace=')
  } finally {
    await page.close()
    server?.close()
    if (FACTORY_DB === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = FACTORY_DB
    if (FACTORY_PROJECTS === undefined) delete process.env.FACTORY_PROJECTS
    else process.env.FACTORY_PROJECTS = FACTORY_PROJECTS
    await rm(directory, { recursive: true, force: true })
  }
})
