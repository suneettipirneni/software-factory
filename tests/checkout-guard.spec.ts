import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startFactory } from '../server/service'
import type { Goal } from '../shared/loops'

test('a late checkout change leads from Team to the live diff alongside the pending decision', async ({
  page,
}) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'factory-late-')))
  const cwd = join(dir, 'shop')
  const before = process.env.FACTORY_DB
  const projects = process.env.FACTORY_PROJECTS
  let server: Awaited<ReturnType<typeof startFactory>> | undefined
  let db: DatabaseSync | undefined
  try {
    process.env.FACTORY_DB = join(dir, 'factory.sqlite')
    process.env.FACTORY_PROJECTS = ''
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-c',
          'user.name=Fixture',
          '-c',
          'user.email=qa@example.invalid',
          '-c',
          'core.hooksPath=/dev/null',
          ...args,
        ],
        {
          cwd: dir,
          env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        },
      )
    git('init', '-qb', 'main', cwd)
    const file = join(cwd, 'cart.ts')
    writeFileSync(file, 'const price=5\n')
    git('-C', cwd, 'add', '.')
    git('-C', cwd, 'commit', '-qm', 'test')
    writeFileSync(file, 'const price=6\n')
    server = await startFactory(cwd, 0, resolve('dist'), resolve('tests/fixtures/codex'))
    db = new DatabaseSync(process.env.FACTORY_DB, { readOnly: true })
    const latest = db.prepare('select body from goals')
    await page.goto(server.url)
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    await page.getByTitle('Goals', { exact: true }).click()
    await click('New goal')
    await page.getByLabel('Goal title').fill('Enforce criterion retries')
    await page.getByLabel('Desired result').fill('Check cart pricing')
    await page.getByLabel('Success criteria').fill('Price is correct\nEmpty cart works')
    await click('Use automatic review')
    await click('Start goal')
    await expect
      .poll(
        () => {
          const goal: Goal | undefined = JSON.parse(String(latest.get()?.body ?? 'null'))
          return goal?.cycle === 2 && goal.steps.at(-1)?.role === 'Tester'
        },
        { timeout: 20000, intervals: [25] },
      )
      .toBe(true)
    writeFileSync(file, 'const price=7\n')
    await expect(page.getByText(/Git checkout changed during verification/)).toBeVisible({
      timeout: 16000,
    })
    await page.getByTitle('Team', { exact: true }).click()
    await page
      .getByRole('region', { name: 'Waiting on you' })
      .getByRole('button', { name: /Recheck Git checkout/ })
      .click()
    await page
      .locator('.team-message[data-jump=true]')
      .getByRole('button', { name: 'Review delivery' })
      .click()
    await click('Inspect working tree')
    await click('View unstaged cart.ts')
    await expect(page.locator('.delivery')).toContainText('Earlier result')
    await expect(page.getByRole('button', { name: 'Approve delivery' })).toBeDisabled()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'late-checkout.png') })
    const original: Goal = JSON.parse(String(latest.get()?.body))
    const job = original.steps.at(-1)!.job
    let dropped = false
    await page.route('**/api/goals', async (route) => {
      if (route.request().postDataJSON()?.action !== 'recheck-delivery' || dropped)
        return route.continue()
      const response = await route.fetch()
      if (!response.ok()) return route.fulfill({ response })
      dropped = true
      await route.abort()
    })
    await click('Recheck & auto-approve')
    await expect.poll(() => dropped).toBe(true)
    await expect
      .poll(() => JSON.parse(String(latest.get()?.body)).status, { timeout: 15000 })
      .toBe('review')
    const verified: Goal = JSON.parse(String(latest.get()?.body))
    expect(verified.verificationRetry?.job).toBe(job)
    expect(verified.outputGuard?.phase).toBe('verified')
    expect(verified.steps.slice(original.steps.length).map((s) => s.role)).toEqual([
      'Tester',
      'Tester',
      'Tester',
      'Reviewer',
    ])
    expect(
      verified.steps.slice(-4).every((s) => s.prompt.includes('Read-only recheck')),
    ).toBeTruthy()
    await expect(page.getByRole('button', { name: 'View delivery record' }).first()).toBeVisible({
      timeout: 15000,
    })
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'recheck-passed.png') })
    const evidence = page.getByRole('region', { name: 'Acceptance evidence' })
    await evidence.getByRole('button', { name: 'Compare cycles' }).click()
    await expect(evidence).toContainText('Cycle 2 · Superseded')
    await expect(evidence).toContainText('Cycle 2 · Recheck')
    await expect(evidence).toContainText('Earlier pass')
    await evidence.scrollIntoViewIfNeeded()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'recheck-history.png') })
  } finally {
    db?.close()
    server?.close()
    if (before === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = before
    if (projects === undefined) delete process.env.FACTORY_PROJECTS
    else process.env.FACTORY_PROJECTS = projects
    rmSync(dir, { recursive: true, force: true })
  }
})
