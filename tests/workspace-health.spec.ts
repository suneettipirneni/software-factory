import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { startFactory } from '../server/service'
import { test as isolated } from './fixtures/workspace'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const shot = async (page: Page, name: string) => {
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
}
const workspace = (page: Page) =>
  page.getByTitle('Workspace details', { exact: true }).first().click()

test('a rejected SQLite event can be saved after storage recovers without replaying a turn', async ({
  page,
}) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-health-')))
  const project = join(temp, 'sample')
  const file = join(temp, 'test.sqlite')
  const old = process.env.FACTORY_DB
  let service: Awaited<ReturnType<typeof startFactory>> | undefined
  let db: DatabaseSync | undefined
  let starts = 0
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts++
  })
  try {
    mkdirSync(project)
    process.env.FACTORY_DB = file
    service = await startFactory(project, 0, resolve('dist'), resolve('tests/fixtures/codex'))
    db = new DatabaseSync(file)
    db.exec(
      "CREATE TRIGGER deny_events BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT, 'simulated event I/O outage'); END",
    )
    await page.goto(service.url)
    await page.getByLabel('New session', { exact: true }).click()
    await page.getByLabel('Session title').fill('Review inventory')
    await page.getByLabel('Instructions').fill('Check the current implementation')
    await button(page, 'Run with Codex').click()
    await expect(page.locator('.inspector')).toContainText('Local event storage failed', {
      timeout: 16000,
    })
    await shot(page, 'interrupted')
    await workspace(page)
    const storage = page.getByRole('region', { name: 'Workspace storage' })
    await expect(storage).toContainText('1 unsaved session outcome')
    await expect(storage).not.toContainText('Workspace changes saved')
    await expect(page.getByText('Backups exclude unsaved session outcomes')).toBeVisible()
    await button(page, 'Retry journal').click()
    await expect(storage).toContainText('Still pending')
    await shot(page, 'pending')
    const job = db.prepare('select id,outcome from jobs').all()
    expect(job).toHaveLength(1)
    expect(job[0].outcome).toBe('running')
    db.exec('DROP TRIGGER deny_events')
    await button(page, 'Refresh storage').click()
    await expect(button(page, 'Retry journal')).toBeEnabled()
    expect(db.prepare('select count(*) as n from events').get()?.n).toBe(0)
    await page.setViewportSize({ width: 320, height: 780 })
    await storage.scrollIntoViewIfNeeded()
    await expect(button(page, 'Retry journal')).toBeInViewport()
    expect(await storage.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await shot(page, 'pending-320')
    await button(page, 'Retry journal').click()
    await expect(storage).toContainText('Journal confirmed')
    await shot(page, 'recovered-320')
    expect(db.prepare('select id,outcome from jobs').all()).toEqual([
      { id: job[0].id, outcome: 'failed' },
    ])
    const events = db.prepare('select seq,body from events').all()
    expect(events).toHaveLength(1)
    expect(events[0].seq).toBe(0)
    expect(JSON.parse(String(events[0].body)).type).toBe('error')
    await page.setViewportSize({ width: 1280, height: 840 })
    await page.reload()
    await workspace(page)
    await expect(storage.getByText('Journal', { exact: true })).toBeVisible()
    await expect(storage).not.toContainText('unsaved session')
    await shot(page, 'after-reload')
    expect(starts).toBe(1)
    expect(errors).toEqual([])
  } finally {
    db?.close()
    service?.close()
    if (old === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = old
    rmSync(temp, { recursive: true, force: true })
  }
})
isolated(
  'ordinary save failures stay actionable after the toast, download privately and retry the latest collection',
  async ({ page }) => {
    let full = true
    await page.route('**/api/state', (route) => {
      if (full && route.request().postDataJSON().key === 'projects')
        return route.fulfill({ status: 507, json: { error: 'SQLite disk full' } })
      return route.continue()
    })
    await page.goto('/')
    const add = async (name: string) => {
      await page.getByTitle('Repository', { exact: true }).click()
      await page.getByRole('menuitem', { name: 'Add project', exact: true }).click()
      await page.getByLabel('Project name', { exact: true }).fill(name)
      await button(page, 'Open project').click()
    }
    await add('inventory')
    await expect(button(page, 'Save failed')).toBeVisible()
    await add('storefront')
    await button(page, 'Save failed').click()
    const storage = page.getByRole('region', { name: 'Workspace storage' })
    await expect(storage).toContainText('SQLite disk full')
    await shot(page, 'save-failed')
    const download = page.waitForEvent('download')
    await button(page, 'Download unsaved changes').click()
    const copy = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
    expect(Object.keys(copy)).toEqual(['projects'])
    expect(copy.projects.sort()).toEqual(['inventory', 'storefront'])
    full = false
    await button(page, 'Retry saving Projects').click()
    await expect(storage).toContainText('Workspace changes saved')
    await expect(button(page, 'Save failed')).toHaveCount(0)
    await page.reload()
    await page.getByTitle('Repository', { exact: true }).click()
    for (const name of copy.projects)
      await expect(page.getByRole('menuitem', { name, exact: true })).toBeVisible()
  },
)
isolated(
  'critical checkout pressure is advisory, refresh distinguishes unavailable and restored capacity',
  async ({ page }) => {
    let free: number | undefined = 16 * 1024 ** 2
    await page.route('**/api/workspace-health', (r) =>
      r.fulfill({
        json: {
          disk: {
            checkout:
              free === undefined
                ? { phase: 'unknown' }
                : { phase: 'available', availableBytes: free, totalBytes: 100 * 1024 ** 3 },
            journal: { phase: 'memory' },
          },
          journal: { phase: 'clear', pending: 0 },
          checkedAt: Date.now(),
        },
      }),
    )
    await page.goto('/')
    await button(page, 'Disk critical').click()
    const storage = page.getByRole('region', { name: 'Workspace storage' })
    await expect(storage).toContainText('16 MiB free')
    await expect(storage).toContainText('In memory')
    await shot(page, 'critical')
    free = undefined
    await button(page, 'Refresh storage').click()
    await expect(storage).toContainText('Space unavailable')
    await expect(storage).not.toContainText('Under 64 MiB')
    free = 4 * 1024 ** 3
    await button(page, 'Refresh storage').click()
    await expect(storage).toContainText('4 GiB free')
    await page.keyboard.press('Escape')
    await expect(button(page, 'Disk critical')).toHaveCount(0)
  },
)

isolated(
  'a conflict waits for a separate rejected save before allowing reload',
  async ({ page, context }) => {
    const other = await context.newPage()
    await Promise.all(
      [page, other].map(async (tab) => {
        await tab.goto('/')
        await tab.getByTitle('Kitchen', { exact: true }).waitFor()
      }),
    )
    let full = true
    await page.route('**/api/state', (route) => {
      if (full && route.request().postDataJSON().key === 'preferences')
        return route.fulfill({ status: 507, json: { error: 'Disk full' } })
      return route.continue()
    })
    await page.getByTitle('Kitchen', { exact: true }).click()
    await expect(button(page, 'Save failed')).toBeVisible()
    for (const [tab, name] of [
      [other, 'remote'],
      [page, 'local'],
    ] as const) {
      await tab.getByTitle('Repository', { exact: true }).click()
      await tab.getByRole('menuitem', { name: 'Add project', exact: true }).click()
      await tab.getByLabel('Project name', { exact: true }).fill(name)
      const write = tab.waitForResponse(
        (r) => r.url().endsWith('/api/state') && r.request().postDataJSON().key === 'projects',
      )
      await button(tab, 'Open project').click()
      expect((await write).status()).toBe(tab === page ? 409 : 200)
    }
    const merge = button(page, 'Keep both and reload')
    await expect(merge).toBeDisabled()
    await expect(button(page, 'Use saved version')).toBeDisabled()
    await shot(page, 'mixed')
    full = false
    await button(page, 'Retry saving Preferences').click()
    await expect(merge).toBeEnabled()
    await Promise.all([page.waitForEvent('domcontentloaded'), merge.click()])
    await page.getByTitle('Repository', { exact: true }).click()
    for (const name of ['local', 'remote'])
      await expect(page.getByRole('menuitem', { name, exact: true })).toBeVisible()
  },
)
