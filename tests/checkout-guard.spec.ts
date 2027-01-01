import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startFactory } from '../server/service'
import type { Goal } from '../shared/loops'

test('a late checkout change leads from Team to the live diff alongside the pending decision', ({
  page,
}) => checkoutRecheck(page, false))
test('a failed checkout recheck returns to the Builder and verifies the correction', ({ page }) =>
  checkoutRecheck(page, true))

test('Team keeps a recheck and its resulting decision on the original Reviewer message', ({
  page,
}) => checkoutRecheck(page, true, true))

async function checkoutRecheck(page: Page, repair: boolean, team = false) {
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
    await page
      .getByLabel('Desired result')
      .fill(repair ? 'Repair after the checkout recheck' : 'Check cart pricing')
    await page.getByLabel('Success criteria').fill('Price is correct\nEmpty cart works')
    await page.getByRole('button', { name: 'Delivery options' }).click()
    await expect(page.getByLabel('Team pipeline')).toHaveText('Automatic review')
    if (repair) {
      await page.getByLabel('Maximum cycles').click()
      await page.getByRole('option', { name: '3', exact: true }).click()
    }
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
    const inline = page.getByRole('region', { name: 'Recheck delivery' })
    await expect(inline).toContainText('Git checkout changed')
    await expect(page.getByRole('button', { name: 'Cycle 2 · On hold', exact: true })).toBeVisible()
    if (!team) {
      await page
        .locator('.team-message[data-jump=true]')
        .getByRole('button', { name: 'Review delivery' })
        .click()
      await click('Inspect working tree')
      await click('View unstaged cart.ts')
      await expect(page.locator('.delivery')).toContainText('Earlier result')
      await expect(page.getByRole('button', { name: 'Approve delivery' })).toBeDisabled()
      if (!repair && process.env.FACTORY_EVIDENCE)
        await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'late-checkout.png') })
    }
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
    const option = page.getByRole('checkbox', { name: /Return failures to the Builder/ })
    if (repair) {
      await expect(option).not.toBeChecked()
      await option.click()
      await expect(option).toBeChecked()
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({
          path: join(
            process.env.FACTORY_EVIDENCE,
            team ? 'team-recheck.png' : 'recheck-continue.png',
          ),
        })
      await click('Recheck & continue automatically')
    } else {
      await expect(option).toHaveCount(0)
      await click('Recheck & auto-approve')
    }
    await expect.poll(() => dropped).toBe(true)
    const progress = page.getByRole('status', { name: 'Recheck progress' })
    if (team) {
      await expect(inline).toHaveCount(0)
      await expect(progress).toContainText('Tester checks passed')
    }
    await expect
      .poll(() => JSON.parse(String(latest.get()?.body)).status, { timeout: 15000 })
      .toBe('review')
    const verified: Goal = JSON.parse(String(latest.get()?.body))
    expect(verified.verificationRetry?.job).toBe(job)
    expect(verified.outputGuard?.phase).toBe('verified')
    const added = verified.steps.slice(original.steps.length)
    expect(verified.cycle).toBe(repair ? 3 : 2)
    if (repair) {
      expect(verified.verificationRetry?.continueWith).toBe('read-only')
      expect(added[4].prompt).toContain('Price changed in the late checkout')
    }
    expect(added.map((s) => s.role)).toEqual([
      'Tester',
      'Tester',
      'Tester',
      'Reviewer',
      ...(repair ? ['Builder', 'Tester', 'Tester', 'Tester', 'Reviewer'] : []),
    ])
    expect(added.slice(0, 4).every((s) => s.prompt.includes('Read-only recheck'))).toBeTruthy()
    if (team) {
      await expect(progress).toContainText('Approved locally', { timeout: 15000 })
      await expect(progress).toContainText('Cycle 3')
      await expect(
        page.getByRole('button', { name: 'Cycle 2 · Superseded', exact: true }),
      ).toBeVisible()
      await progress.scrollIntoViewIfNeeded()
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({
          path: join(process.env.FACTORY_EVIDENCE, 'team-recheck-approved.png'),
        })
      await progress.getByRole('button', { name: 'View latest review' }).click()
      await expect(page.locator('.delivery')).toContainText('Automatically approved locally')
      return
    }
    await expect(page.getByRole('button', { name: 'View delivery record' }).first()).toBeVisible({
      timeout: 15000,
    })
    if (!repair && process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'recheck-passed.png') })
    const evidence = page.getByRole('region', { name: 'Acceptance evidence' })
    await evidence.getByRole('button', { name: 'Compare cycles' }).click()
    if (!repair) await expect(evidence).toContainText('Cycle 2 · Superseded')
    await expect(evidence).toContainText('Cycle 2 · Recheck')
    await expect(evidence).toContainText(repair ? 'Fixed' : 'Earlier pass')
    await evidence.scrollIntoViewIfNeeded()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({
        path: join(
          process.env.FACTORY_EVIDENCE,
          repair ? 'recheck-repaired.png' : 'recheck-history.png',
        ),
      })
  } finally {
    db?.close()
    server?.close()
    if (before === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = before
    if (projects === undefined) delete process.env.FACTORY_PROJECTS
    else process.env.FACTORY_PROJECTS = projects
    rmSync(dir, { recursive: true, force: true })
  }
}
