import { expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { join } from 'node:path'
import { test } from './fixtures/workspace'
import { changedRun } from '../shared/github'

const pin = { repo: 'org/web', run: 512382352, attempt: 3, head: 'a'.repeat(40) }
const failed = { status: 'completed', conclusion: 'failure' }
const title = 'Reproduce the Linux failure'
const job = {
  id: 901,
  name: 'Linux · Node 24',
  ...failed,
  stepCount: 1,
  steps: [{ ...failed, number: 5, name: 'Check package exports' }],
}
let mode: 'normal' | 'offline' | 'changed' | 'rerun' | 'wait' = 'normal'
let reads = 0
let ready: () => void
test.use({
  githubRead: async ({}, use) => {
    mode = 'normal'
    reads = 0
    const wait = new Promise<void>((resolve) => {
      ready = resolve
    })
    await use(async (_cwd, body) => {
      reads++
      if (mode === 'offline') throw Error('internal gh failure')
      if (mode === 'wait') await wait
      const params = body as { workflow?: { attempt?: number } }
      const attempt = mode === 'rerun' ? 4 : pin.attempt
      if (params.workflow) {
        if (params.workflow.attempt && params.workflow.attempt !== attempt) throw Error(changedRun)
        return {
          repo: pin.repo,
          runs: [
            { ...pin, attempt, ...failed, name: 'Integration tests', headBranch: 'feat/modules' },
          ],
          issues: [],
          pulls: [],
          unavailable: [],
        }
      }
      return {
        ...pin,
        attempt,
        total: 1,
        jobs: [mode === 'changed' ? { ...job, name: 'Different package' } : job],
      }
    })
  },
})
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function audit(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary])).toEqual([])
  for (const el of await page.locator('[role=dialog],.ci-pin').all())
    expect(await el.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
}
async function draft(page: Page) {
  await page.goto('/')
  await page.getByTitle('GitHub', { exact: true }).click()
  await page
    .getByLabel('GitHub repository')
    .fill('https://github.com/org/web/actions/runs/' + pin.run)
  await button(page, 'Open run').click()
  await page.getByLabel('Select ' + job.name).check()
  await button(page, 'Draft investigation (1)').click()
  await page.getByLabel('Session title', { exact: true }).fill(title)
  return page.getByLabel('Instructions', { exact: true })
}
async function queue(page: Page) {
  await button(page, 'Add to queue').click()
  await expect(button(page, 'Review and launch')).toBeVisible()
  await page.evaluate(() =>
    (window as unknown as { __factoryFlushWrites: () => Promise<void> }).__factoryFlushWrites(),
  )
  await page.reload()
  await page.getByTitle('Reports', { exact: true }).click()
  await page.getByRole('tab', { name: 'Queue', exact: true }).click()
}
test('operator edits survive CI verification failure and retry, reopens the verified source after a restart', async ({
  page,
}) => {
  const input = await draft(page)
  const instructions = 'Check packaging first.\n\n' + (await input.inputValue())
  await input.fill(instructions)
  const card = page.getByRole('group', { name: 'CI investigation' })
  await card.getByRole('button', { name: /1 selected job/ }).click()
  await expect(card).toContainText('Check package exports')
  await audit(page, 'draft')
  const damaged =
    instructions.replace('Check package exports', 'Different failure') +
    '\nKeep the command output.'
  await input.fill(damaged)
  const launch = button(page, 'Run with Codex')
  await expect(launch).toBeDisabled()
  await page.setViewportSize({ width: 320, height: 760 })
  await card.scrollIntoViewIfNeeded()
  await audit(page, 'edited-320')
  await button(page, 'Restore CI metadata').click()
  await expect(input).toHaveValue(instructions)
  await button(page, 'Undo restore').click()
  await expect(input).toHaveValue(damaged)
  await expect(launch).toBeDisabled()
  await button(page, 'Restore CI metadata').click()
  await page.setViewportSize({ width: 1300, height: 840 })
  await queue(page)
  await page.locator('.queue-item').getByText(title).click()
  await expect(card).toContainText('Queued')
  await button(page, 'Review and launch').click()
  await expect(input).toHaveValue(instructions)
  mode = 'offline'
  await launch.click()
  await expect(page.getByRole('alert')).toContainText('Could not verify CI')
  await expect(input).toHaveValue(instructions)
  await audit(page, 'offline')
  mode = 'changed'
  await launch.click()
  await expect(page.getByRole('alert')).toContainText('selected failures changed')
  await audit(page, 'changed')
  mode = 'wait'
  await launch.click()
  await expect(page.getByText('Checking GitHub…')).toBeVisible()
  await expect(input).toBeDisabled()
  await audit(page, 'checking')
  ready()
  const log = page.locator('.inspector .log')
  await expect(card).toContainText('Checked at launch')
  await expect(page.locator('.inspector .status')).toHaveText('In review', { timeout: 12000 })
  await expect(log).toContainText('Factory ready')
  await audit(page, 'verified')
  const count = reads
  mode = 'offline'
  await page.getByLabel('Message', { exact: true }).fill('Check again')
  await page.getByLabel('Send to Codex').click()
  await expect(log).toContainText('Factory resumed', { timeout: 12000 })
  expect(reads).toBe(count)
  mode = 'rerun'
  await button(page, 'View latest run').click()
  await expect(page.getByText('Attempt 4 · failure')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Related CI work' })).toContainText(
    'Past attempt 3',
  )
})
test('batch keeps a superseded investigation queued without launching, then rechecks on retry', async ({
  page,
}) => {
  await draft(page)
  await queue(page)
  const select = page.getByLabel('Select ' + title)
  await select.check()
  async function start() {
    await button(page, 'Run selected · 1').click()
    await expect(page.getByRole('dialog')).toContainText('recheck selected failures')
    await button(page, 'Start 1 read-only sessions').click()
  }
  mode = 'rerun'
  await start()
  await expect(page.getByText(/1 still queued.*CI attempt/)).toBeVisible()
  await expect(select).toBeChecked()
  mode = 'normal'
  await start()
  await expect(page.locator('.inspector .log')).toContainText('Factory ready', { timeout: 12000 })
  await expect(page.getByText('Checked at launch')).toBeVisible()
})

test('a faster unrelated session can finish while the same batch is verifying GitHub', async ({
  page,
}) => {
  await draft(page)
  await queue(page)
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title', { exact: true }).fill('Check package contents')
  await queue(page)
  await button(page, 'Select ready · 2').click()
  await button(page, 'Run selected · 2').click()
  mode = 'wait'
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/start') && !!r.request().postDataJSON().session?.investigation,
  )
  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/state') &&
      r
        .request()
        .postDataJSON()
        .value?.some((t: { outcome: string }) => t.outcome === 'completed'),
  )
  await button(page, 'Start 2 read-only sessions').click()
  await saved
  ready()
  const accepted = await response
  expect(accepted.status(), await accepted.text()).toBe(200)
  await expect(page.getByText('Nothing queued', { exact: true })).toBeVisible()
})

test('compare a rejected investigation without changing the brief or replacing its queue identity', async ({
  page,
}) => {
  const input = await draft(page)
  const note = 'Inspect packaging first.\n\n' + (await input.inputValue())
  await input.fill(note)
  await queue(page)
  await page.locator('.queue-item').getByText(title).click()
  await button(page, 'Review and launch').click()
  const starts: unknown[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.postDataJSON().queueId)
  })
  mode = 'changed'
  await button(page, 'Run with Codex').click()
  const compare = button(page, 'Compare latest run')
  await expect(compare).toBeVisible()
  for (const shortcut of ['Control+n', 'Meta+k']) {
    await page.keyboard.press(shortcut)
    await expect(input).toHaveValue(note)
    await expect(compare).toBeVisible()
  }
  await compare.click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Job 901 was renamed')
  await audit(page, 'compare-job')
  mode = 'offline'
  const again = button(page, 'Compare again')
  await again.click()
  await expect(alert).toContainText('Comparison unavailable')
  await expect(alert).not.toContainText('Job 901')
  mode = 'wait'
  const reading = page.waitForRequest((r) => r.url().endsWith('/api/github'))
  await again.click()
  await reading
  await button(page, 'Cancel comparison').click()
  mode = 'rerun'
  await compare.click()
  await expect(alert).toContainText('Newer attempt available')
  await expect(alert.getByRole('link')).toHaveAttribute('href', /attempts\/4$/)
  ready()
  await page.setViewportSize({ width: 320, height: 760 })
  await audit(page, 'compare-320')
  await expect(alert).toContainText('Newer attempt available')
  await expect(input).toHaveValue(note)
  expect(starts).toHaveLength(1)
  mode = 'normal'
  await again.click()
  await expect(alert).toContainText('Selected failures still match')
  await button(page, 'Run with Codex').click()
  await expect(page.locator('.inspector .status')).toHaveText('In review', { timeout: 12000 })
  expect(starts).toHaveLength(2)
  expect(starts[1]).toEqual(starts[0])
  expect(typeof starts[0]).toBe('number')
})

test('a missing acknowledgement and journal probe retry the exact immediate launch once', async ({
  page,
}) => {
  const input = await draft(page)
  const original = await input.inputValue()
  const requests: { requestId: string }[] = []
  await page.route('**/api/events', (route) => route.abort(), { times: 1 })
  await page.route('**/api/start', async (route) => {
    requests.push(route.request().postDataJSON())
    if (requests.length === 1) {
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      return route.abort()
    }
    return route.continue()
  })
  mode = 'wait'
  await button(page, 'Run with Codex').click()
  await expect(page.getByText('Checking GitHub…')).toBeVisible()
  await expect(page.getByLabel('Session title', { exact: true })).toBeDisabled()
  for (const name of ['Codex agent', 'Access', 'Playbook'])
    await expect(page.getByRole('combobox', { name, exact: true })).toBeDisabled()
  await page.keyboard.press('Control+k')
  await expect(input).toHaveValue(original)
  ready()
  const retry = button(page, 'Retry same request')
  await expect(retry).toBeVisible()
  await expect(page.getByText('Waiting for launch confirmation.')).toBeVisible()
  await expect(button(page, 'Run with Codex')).toBeDisabled()
  await expect(input).toBeDisabled()
  await page.keyboard.press('Meta+n')
  await expect(retry).toBeVisible()
  await audit(page, 'uncertain')
  const count = reads
  mode = 'offline'
  await retry.click()
  await expect(page.locator('.inspector .log')).toContainText('Factory ready', { timeout: 12000 })
  expect(reads).toBe(count)
  expect(requests).toHaveLength(2)
  expect(requests[0]).toEqual(requests[1])
  await page.reload()
  await page.getByTitle('Sessions', { exact: true }).click()
  await expect(page.getByText(title, { exact: true })).toHaveCount(1)
})
