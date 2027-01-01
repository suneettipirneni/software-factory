import { test, expect } from '@playwright/test'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { startFactory } from '../server/service'
import type { Goal } from '../shared/loops'

test('Team resumes one durable revision after SQLite refuses the first Builder reservation', async ({
  page,
}) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'factory-revision-')))
  const { FACTORY_DB, FACTORY_PROJECTS } = process.env
  const file = join(root, 'journal.sqlite')
  process.env.FACTORY_DB = file
  process.env.FACTORY_PROJECTS = ''
  let server: Awaited<ReturnType<typeof startFactory>> | undefined
  let db: DatabaseSync | undefined
  const start = () => startFactory(root, 0, resolve('dist'), resolve('tests/fixtures/codex'))
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  try {
    server = await start()
    await page.goto(server.url)
    await page.getByTitle('Goals', { exact: true }).click()
    await click('New goal')
    await page.getByLabel('Goal title').fill('Enforce criterion retries')
    await page.getByLabel('Desired result').fill('Verify cart prices')
    await page.getByLabel('Success criteria').fill('Price exact\nEmpty cart supported')
    await page.getByRole('button', { name: 'Delivery options' }).click()
    await expect(page.getByLabel('Team pipeline')).toHaveText('Automatic review')
    await page.getByRole('switch', { name: 'Review visual proof' }).click()
    await page.getByLabel('Maximum cycles').click()
    await page.getByRole('option', { name: '3', exact: true }).click()
    await click('Start goal')
    await page
      .getByRole('button', { name: 'Review delivery', exact: true })
      .click({ timeout: 25000 })
    const text = 'Verify the expired discount case.'
    await page.getByLabel('Review notes', { exact: true }).fill(text)
    db = new DatabaseSync(file)
    const latest = db.prepare('select body from goals')
    const goal = (): Goal => JSON.parse(String(latest.get()?.body))
    const original = goal()
    db.exec(`CREATE TRIGGER reject_reservation BEFORE UPDATE ON goals
      WHEN json_extract(NEW.body,'$.cycle')=3 AND json_extract(NEW.body,'$.status')='running'
      BEGIN SELECT RAISE(ABORT,'no space'); END;`)
    const failure = page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/goals') && r.request().postDataJSON()?.action === 'revise-delivery',
    )
    await click('Send to Builder')
    expect((await failure).ok()).toBe(false)
    expect(goal().status).toBe('paused')
    expect(goal().guides).toHaveLength(1)
    expect(goal().steps).toHaveLength(original.steps.length)
    db.exec('DROP TRIGGER reject_reservation')
    await page.goto('about:blank')
    server.close()
    server = await start()
    await page.goto(server.url)
    await page.getByTitle('Team', { exact: true }).click()
    await page
      .getByRole('region', { name: 'Waiting on you' })
      .getByRole('button', { name: /Resume saved cycle 3/ })
      .click()
    const panel = page.getByRole('region', { name: 'Revision handoff' })
    await expect(panel).toContainText(text)
    await expect(panel).toContainText('Cycle 3 of 3')
    await expect(panel.getByRole('button', { name: 'Edit review' })).toHaveCount(0)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({
        path: join(process.env.FACTORY_EVIDENCE, 'team-revision-resume.png'),
      })
    await click('Resume revision')
    await expect.poll(() => goal().status, { timeout: 18000 }).toBe('review')
    expect(
      goal()
        .steps.slice(original.steps.length)
        .map((s) => s.role),
    ).toEqual(['Builder', 'Tester', 'Tester', 'Tester', 'Reviewer'])
    expect(goal().steps.at(-1)?.prompt).toContain(text)
    expect(goal().guides).toHaveLength(1)
    await expect(panel).toHaveCount(0)
  } finally {
    db?.close()
    server?.close()
    if (FACTORY_DB === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = FACTORY_DB
    if (FACTORY_PROJECTS === undefined) delete process.env.FACTORY_PROJECTS
    else process.env.FACTORY_PROJECTS = FACTORY_PROJECTS
    await rm(root, { recursive: true, force: true })
  }
})
