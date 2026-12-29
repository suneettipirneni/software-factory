import { expect, type Page } from '@playwright/test'
import { test } from './fixtures/workspace'
import { changedRun } from '../shared/github'
import AxeBuilder from '@axe-core/playwright'
import { join } from 'node:path'

const repo = 'org/widget',
  run = 52241894009,
  head = '1'.repeat(40)
const link = 'https://github.com/' + repo + '/actions/runs/' + run
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function audit(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary])).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  for (const dialog of await page.getByRole('dialog').all())
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
}

async function setup(page: Page) {
  let attempt = 2
  let starts = 0
  let reads = 0
  let mode: 'normal' | 'offline' | 'changed' | 'delayed' = 'normal'
  let release!: () => void
  const pending = new Promise<void>((r) => {
    release = r
  })
  const jobs = ['unit-linux', 'lint-macos', 'build-ios'].map((name, i) => {
    const conclusion = i < 2 ? 'failure' : 'success'
    return {
      id: 10 + i,
      name,
      status: 'completed',
      conclusion,
      stepCount: 2,
      steps: [
        { number: 1, name: 'private setup', status: 'completed', conclusion: 'success' },
        { number: 2, name: name + ' step', status: 'completed', conclusion },
      ],
    }
  })
  page.on('request', (req) => {
    if (req.url().endsWith('/api/start')) starts++
  })
  await page.route('**/api/github', async (route) => {
    const body = route.request().postDataJSON()
    reads++
    expect(body.repo).toBe(repo)
    const id = { repo, run, attempt, head }
    if (mode === 'delayed') await pending
    if (mode === 'offline') return route.fulfill({ status: 400, json: { error: 'offline' } })
    if (body.workflow) {
      expect(body.workflow.run).toBe(run)
      if (body.workflow.attempt && body.workflow.attempt !== attempt)
        return route.fulfill({ status: 400, json: { error: changedRun } })
      return route.fulfill({
        json: {
          repo,
          runs: [
            {
              ...id,
              name: 'CI checks',
              headBranch: 'feature',
              status: 'completed',
              conclusion: attempt === 2 ? 'failure' : 'success',
            },
          ],
          pulls: [],
          issues: [],
          unavailable: [],
        },
      })
    }
    expect(body).toEqual(id)
    const list = structuredClone(jobs)
    if (mode === 'changed') list[0].steps[1].name = 'different step'
    if (attempt === 3) list.splice(0, 2)
    return route.fulfill({ json: { ...id, total: list.length, jobs: list } })
  })
  await page.goto('/')
  await page.getByTitle('GitHub', { exact: true }).click()
  const input = page.getByLabel('GitHub repository')
  await input.fill(link + '/attempts/2')
  await button(page, 'Open run').click()
  await page.getByLabel('Select unit-linux').check()
  await expect(page.getByText('private setup')).toHaveCount(0)
  await expect(page.getByText('unit-linux step')).toBeVisible()
  await button(page, '1 other step').first().click()
  await expect(page.getByText('private setup')).toBeVisible()
  await button(page, '1 other step').first().click()
  await button(page, 'Discuss in Team').click()
  const note = page.getByLabel('Message', { exact: true })
  await note.fill('Check only the Linux failure')
  return {
    note,
    mode: (value: typeof mode) => {
      mode = value
    },
    rerun: () => {
      attempt++
    },
    release,
    reads: () => reads,
    starts: () => starts,
  }
}

test('CI selection survives a retry, stays local after reload and links back to a later passing attempt', async ({
  page,
}) => {
  const ctx = await setup(page)
  const preview = page.getByRole('dialog')
  await expect(preview).toContainText('unit-linux step')
  await expect(preview).not.toContainText(/lint-macos|build-ios|private setup/)
  await page.setViewportSize({ width: 320, height: 740 })
  await audit(page, 'ci-confirm-320')
  ctx.mode('offline')
  await button(page, 'Post to Team').click()
  await expect(button(page, 'Retry verification')).toBeVisible()
  await expect(ctx.note).toHaveValue('Check only the Linux failure')
  ctx.mode('normal')
  await button(page, 'Retry verification').click()
  const snapshot = page.getByRole('region', { name: /CI snapshot/ })
  await expect(snapshot).toContainText('unit-linux step')
  await audit(page, 'ci-card-320')
  const actions = page
    .locator('.team-message')
    .filter({ has: snapshot })
    .getByRole('button', { name: 'More message actions' })
  await actions.click()
  const menu = page.getByRole('dialog', { name: 'Message actions' })
  await expect(menu).toBeVisible()
  await audit(page, 'ci-actions-320')
  await menu.getByRole('button', { name: 'Discuss thread', exact: true }).click()
  await expect(menu).toHaveCount(0)
  const topic = page.getByLabel('Discussion topic')
  await expect(topic).toHaveValue(/unit-linux step/)
  await expect(topic).not.toHaveValue(/lint-macos|build-ios|private setup/)
  await expect(topic).toHaveValue(/attempts\/2/)
  await page.keyboard.press('Escape')
  await page.evaluate(() =>
    (window as unknown as { __factoryFlushWrites: () => Promise<void> }).__factoryFlushWrites(),
  )
  const count = ctx.reads()
  await page.reload()
  await page.getByLabel('Open navigation').click()
  await page.getByRole('menuitem', { name: 'GitHub' }).click()
  await page.getByRole('region', { name: 'Team discussions' }).getByRole('button').first().click()
  await expect(snapshot).toBeVisible()
  expect(ctx.reads()).toBe(count)
  ctx.rerun()
  await button(page, 'View latest run').click()
  await expect(page.getByText('Earlier attempt', { exact: true })).toBeVisible()
  await expect(page.getByText('Attempt 3 · success')).toBeVisible()
  await expect(page.getByText('1 job passed on attempt 3')).toBeVisible()
  await expect(button(page, 'Draft investigation')).toHaveCount(0)
  await audit(page, 'ci-rerun-320')
  await page.setViewportSize({ width: 1360, height: 820 })
  await audit(page, 'ci-rerun')
  await page.getByRole('button', { name: /Earlier attempt/ }).click()
  await expect(snapshot).toContainText('attempt 2')
  expect(ctx.starts()).toBe(0)
})
test('changed steps or a superseded workflow block sharing and preserve the original note', async ({
  page,
}) => {
  const ctx = await setup(page)
  ctx.mode('changed')
  await button(page, 'Post to Team').click()
  await expect(page.getByRole('alert')).toContainText('selection changed')
  await expect(ctx.note).toHaveValue('Check only the Linux failure')
  await expect(button(page, 'Post to Team')).toBeDisabled()
  await button(page, 'Cancel').click()
  ctx.mode('normal')
  ctx.rerun()
  await button(page, 'Refresh').click()
  await button(page, 'Load latest attempt').click()
  await expect(page.getByText('Attempt 3 · success')).toBeVisible()
  await expect(page.getByText('Earlier attempt')).toHaveCount(0)
  expect(ctx.starts()).toBe(0)
})
test('dismissal during verification leaves no post or second metadata request', async ({
  page,
}) => {
  const ctx = await setup(page)
  ctx.mode('delayed')
  await button(page, 'Post to Team').click()
  await expect.poll(ctx.reads).toBe(3)
  await button(page, 'Cancel').click()
  ctx.release()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(button(page, 'Discuss in Team')).toBeVisible()
  await expect(page.getByText('Select failed jobs to start a local discussion.')).toBeVisible()
  expect(ctx.reads()).toBe(3)
  expect(ctx.starts()).toBe(0)
})

test('a saved investigation narrows a new draft to remaining failures and stays historical after a rerun', async ({
  page,
}) => {
  const ctx = await setup(page)
  await button(page, 'Cancel').click()
  const draft = (count: number) => button(page, 'Draft investigation (' + count + ')')
  await draft(1).click()
  const instructions = page.getByLabel('Instructions', { exact: true })
  await expect(instructions).toHaveValue(/unit-linux step/)
  await page.getByLabel('Session title', { exact: true }).fill('Trace the Linux build')
  await button(page, 'Add to queue').click()
  await expect(button(page, 'Review and launch')).toBeVisible()
  await page.evaluate(() =>
    (window as unknown as { __factoryFlushWrites: () => Promise<void> }).__factoryFlushWrites(),
  )
  await page.reload()
  await page.getByTitle('GitHub', { exact: true }).click()
  await page.getByLabel('GitHub repository').fill(link)
  await button(page, 'Open run').click()
  const related = page.getByRole('region', { name: 'Related CI work' })
  await expect(related).toContainText('Queued')
  await expect(related).toContainText('unit-linux')
  await expect(related).not.toContainText('lint-macos')
  const linux = page.getByLabel('Select unit-linux')
  const lint = page.getByLabel('Select lint-macos')
  await linux.check()
  await lint.check()
  await audit(page, 'queued-session')
  const reads = ctx.reads()
  await draft(2).click()
  const warning = page.getByRole('alertdialog')
  await expect(warning).toContainText('lint-macos')
  await expect(warning).toContainText('Queued')
  await audit(page, 'overlap')
  await page.setViewportSize({ width: 320, height: 700 })
  await audit(page, 'overlap-320')
  await button(page, 'Cancel').click()
  await expect(linux).toBeChecked()
  await expect(lint).toBeChecked()
  expect(ctx.reads()).toBe(reads)
  await draft(2).click()
  await button(page, 'Draft all (2)').click()
  await expect(instructions).toHaveValue(/unit-linux step[\s\S]*lint-macos step/)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1360, height: 820 })
  await draft(2).click()
  await button(page, 'Draft remaining (1)').click()
  await expect(instructions).toHaveValue(/lint-macos step/)
  await expect(instructions).not.toHaveValue(/unit-linux|build-ios|private setup/)
  await audit(page, 'remaining')
  await page.keyboard.press('Escape')
  await expect(linux).not.toBeChecked()
  await expect(lint).toBeChecked()
  ctx.rerun()
  await button(page, 'Refresh').click()
  await expect(page.getByText('1 job passed on attempt 3')).toBeVisible()
  await expect(related).toContainText(/attempt 2/i)
  await audit(page, 'past-session')
  await related.getByRole('button', { name: /^Inspect SF-/ }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Trace the Linux build')
  expect(ctx.starts()).toBe(0)
})

test('canceling a slow draft verification preserves choices and ignores a late success', async ({
  page,
}) => {
  const ctx = await setup(page)
  await button(page, 'Cancel').click()
  const draft = button(page, 'Draft investigation (1)')
  ctx.mode('offline')
  await draft.click()
  await expect(page.getByRole('alert')).toContainText('offline')
  await expect(page.getByLabel('Select unit-linux')).toBeChecked()
  ctx.mode('delayed')
  await draft.click()
  await expect.poll(ctx.reads).toBe(4)
  await expect(page.getByText('Checking run…')).toBeVisible()
  await button(page, 'Cancel').click()
  const response = page.waitForResponse((r) => r.url().endsWith('/api/github'))
  ctx.release()
  await (await response).finished()
  await expect(draft).toBeEnabled()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByLabel('Select unit-linux')).toBeChecked()
  expect(ctx.starts()).toBe(0)
})
