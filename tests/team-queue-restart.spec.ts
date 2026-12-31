import { legacyLibrary } from '../src/workspace/agentProfiles'
import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { startFactory } from '../server/service'

test('queued replies survive server restart without spending a turn or moving the channel into a thread', async ({
  browser,
}) => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'factory-queued-')))
  const { FACTORY_DB, FACTORY_PROJECTS } = process.env
  const file = join(folder, 'queue.sqlite')
  process.env.FACTORY_DB = file
  process.env.FACTORY_PROJECTS = ''
  let service: Awaited<ReturnType<typeof startFactory>> | undefined
  const launches: string[] = []
  const jobs = () => {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      return db.prepare('SELECT id FROM jobs').all().length
    } finally {
      db.close()
    }
  }
  async function boot(seed = false) {
    service = await startFactory(folder, 0, resolve('dist'), resolve('tests/fixtures/codex'))
    const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
    page.on('request', (r) => {
      if (r.url().endsWith('/api/start')) launches.push(r.postDataJSON().prompt)
    })
    if (seed) {
      const saved = await page.request.post(new URL('/api/state', service.url).href, {
        headers: { Origin: new URL(service.url).origin, 'X-Factory': '1' },
        data: { key: 'library', value: legacyLibrary() },
      })
      expect(saved.ok()).toBeTruthy()
    }
    await page.goto(service.url)
    await page.getByTitle('Team', { exact: true }).click()
    return page
  }
  async function send(page: Page, text: string) {
    const field = page.getByLabel('Team message', { exact: true })
    await field.fill(text)
    await field.press('Enter')
    await expect(field).toHaveText('')
  }
  const flush = (page: Page) =>
    page.evaluate(() =>
      (window as unknown as { __factoryFlushWrites: () => Promise<void> }).__factoryFlushWrites(),
    )
  const shot = async (page: Page, name: string) => {
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
  }
  try {
    await writeFile(join(folder, 'README.md'), '# Test project')
    const first = await boot(true)
    // Interrupt just before admission. The saved launch intent is uncertain,
    // while later sends are known to have never reached the runner.
    await first.route('**/api/start', () => {})
    await send(first, 'Review tax rounding')
    await expect.poll(() => launches.length).toBe(1)
    await first
      .locator('.team-channels')
      .getByRole('button', { name: /engineering/ })
      .click()
    await send(first, 'Inspect the parser')
    await expect(first.getByText('Reply queued · Builder')).toBeVisible()
    await first
      .locator('.team-channels')
      .getByRole('button', { name: /review/ })
      .click()
    await send(first, 'Check the receipt')
    await expect(first.getByText('Reply queued · Reviewer')).toBeVisible()
    await flush(first)
    await shot(first, 'replies-before-restart')
    await first.close()
    service?.close()
    const page = await boot()
    const list = page.getByRole('region', { name: 'Pending replies' })
    await expect(list.getByRole('button', { name: /Unconfirmed .*Review tax/ })).toBeVisible()
    await expect(list.getByRole('button', { name: /Paused/ })).toHaveCount(2)
    await list.getByRole('button', { name: /Paused .*Check the receipt/ }).click()
    await expect(page.locator('.team-message[data-jump=true]')).toContainText('Check the receipt')
    await page.getByRole('button', { name: 'Dismiss', exact: true }).click()
    await list.getByRole('button', { name: /Paused .*Inspect the parser/ }).click()
    await expect(page.locator('.team-location')).not.toContainText('Thread')
    await expect(page.locator('.team-message[data-jump=true]')).toContainText('Inspect the parser')
    await shot(page, 'replies-after-restart')
    expect(jobs()).toBe(0)
    expect(launches).toHaveLength(1)
    await page.getByRole('button', { name: 'Resume reply' }).click()
    await expect(page.locator('[data-chat-receipt^="discussion-"]')).toHaveCount(1, {
      timeout: 15000,
    })
    await expect(page.locator('.team-location')).not.toContainText('Thread')
    expect(launches).toHaveLength(2)
    expect(launches[1]).toContain('Inspect the parser')
    expect(launches[1]).not.toMatch(/tax rounding|Check the receipt/)
    expect(jobs()).toBe(1)
    await expect(list.getByRole('button', { name: /Paused/ })).toHaveCount(0)
    await flush(page)
    await page.reload()
    await page.getByTitle('Team', { exact: true }).click()
    await expect(list.getByRole('button', { name: /Unconfirmed .*Review tax/ })).toBeVisible()
    await expect(list.getByRole('button', { name: /Paused/ })).toHaveCount(0)
    expect(launches).toHaveLength(2)
    await page.close()
    service?.close()

    // Lose both the POST response and the subsequent read of the job.
    // A manual retry must replay the receipt, never launch a second job.
    const lost = await boot()
    const requests: string[] = []
    await lost.route('**/api/start', async (route) => {
      const request = route.request()
      requests.push(request.postDataJSON().requestId)
      if (requests.length > 1) return route.continue()
      const accepted = await route.fetch()
      expect(accepted.ok()).toBe(true)
      await route.abort('failed')
    })
    await lost.route('**/api/events', (route) => route.abort('failed'), { times: 1 })
    await send(lost, 'Check invoice rounding')
    const retry = lost.getByRole('button', { name: 'Retry reply' })
    await expect(retry.last()).toBeVisible()
    await expect.poll(() => requests.length).toBe(1)
    await expect(retry).toHaveCount(2)
    expect(jobs()).toBe(2)
    await retry.last().click()
    await expect(lost.locator('[data-chat-receipt^="discussion-"]')).toHaveCount(1)
    expect(requests).toEqual([requests[0], requests[0]])
    expect(jobs()).toBe(2)

    // Another accepted launch loses confirmation. Reload instead of retrying.
    await lost.route(
      '**/api/start',
      async (route) => {
        const accepted = await route.fetch()
        expect(accepted.ok()).toBe(true)
        await route.abort('failed')
      },
      { times: 1 },
    )
    await lost.route('**/api/events', (route) => route.abort('failed'), { times: 1 })
    await send(lost, 'Check the total')
    await expect(retry).toHaveCount(2)
    await flush(lost)
    await lost.reload()
    await lost.getByTitle('Team', { exact: true }).click()
    await expect(lost.locator('[data-chat-receipt^="discussion-"]')).toHaveCount(2)
    await expect(retry).toHaveCount(1)
    expect(jobs()).toBe(3)
    await expect(lost.getByText(/failed to start/i)).toHaveCount(0)
    await shot(lost, 'replies-lost-confirmation')
    await lost.close()
  } finally {
    service?.close()
    if (FACTORY_DB === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = FACTORY_DB
    if (FACTORY_PROJECTS === undefined) delete process.env.FACTORY_PROJECTS
    else process.env.FACTORY_PROJECTS = FACTORY_PROJECTS
    await rm(folder, { recursive: true, force: true })
  }
})
