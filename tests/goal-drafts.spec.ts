import { openView } from './fixtures/openView'
import type { RecordItem } from '../shared/contracts'
import { expect, type Page } from '@playwright/test'
import { join } from 'node:path'
import { test } from './fixtures/workspace'
import type { GoalInput } from '../shared/loops'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const nav = (p: Page) => p.getByTitle('Goals', { exact: true }).click()
async function shot(p: Page, name: string) {
  if (process.env.FACTORY_EVIDENCE)
    await p.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
}
async function open(p: Page, title: string) {
  await button(p, 'Goal drafts').click()
  await button(p, 'Edit ' + title).click()
}
async function prepare(p: Page) {
  await p.goto('/')
  await nav(p)
  await button(p, 'New goal').click()
  await p.getByRole('button', { name: 'Delivery options' }).click()
  await p.getByRole('button', { name: 'Use standard delivery' }).click()
  await p.getByLabel('Goal title').fill('Edge cases')
  await p.getByLabel('Desired result').fill('Check the checkout.')
  await p.getByLabel('Success criteria').fill('Review the tests')
  await p.getByRole('switch', { name: 'Review Builder handoffs' }).click()
}
test('partial drafts survive reload without Codex, then support cancellation and explicit discard at 320px', async ({
  page,
}) => {
  let starts = 0
  await page.route('**/api/info', async (r) => {
    const response = await r.fetch()
    await r.fulfill({
      response,
      json: {
        ...(await response.json()),
        runnerStatus: { phase: 'unavailable', reason: 'CLI unavailable' },
      },
    })
  })
  page.on('request', (r) => {
    if (r.url().endsWith('/api/goals') && r.postDataJSON().action === 'start') starts++
  })
  await page.goto('/')
  await nav(page)
  await button(page, 'New goal').click()
  await expect(button(page, 'Start goal')).toBeDisabled()
  await page.getByLabel('Goal title').fill('Inventory')
  await button(page, 'Save draft').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await nav(page)
  await button(page, 'Goal drafts').click()
  await expect(button(page, 'Edit Inventory')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 720 })
  const dialog = page.getByRole('dialog')
  await expect(button(page, 'Discard Inventory')).toBeInViewport()
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await shot(page, 'picker-320')
  await button(page, 'Discard Inventory').click()
  await button(page, 'Keep draft').click()
  await button(page, 'Edit Inventory').click()
  await expect(page.getByLabel('Goal title')).toHaveValue('Inventory')
  await expect(page.getByLabel('Desired result')).toHaveValue('')
  await expect(button(page, 'Save draft')).toBeInViewport()
  await shot(page, 'offline-320')
  await page.keyboard.press('Escape')
  await expect(button(page, 'Edit Inventory')).toBeFocused()
  await button(page, 'Discard Inventory').click()
  await button(page, 'Discard draft').click()
  await expect(dialog).toContainText('0 of 30')
  expect(starts).toBe(0)
})
test('a pre-admission disconnect restores the same request and Team excerpt after a renderer restart', async ({
  page,
}) => {
  const starts: { requestId: string; draftRevision: string; input: GoalInput }[] = []
  await page.route('**/api/goals', (r) => {
    const body = r.request().postDataJSON()
    if (body.action === 'start') {
      starts.push(body)
      if (starts.length === 1) return r.abort()
    }
    return r.continue()
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  for (const text of ['Check fees', 'Excluded reply']) {
    await page.getByLabel('Team message').fill(text)
    await button(page, 'Post').click()
    if (text === 'Check fees') await button(page, 'Reply').click()
  }
  await button(page, 'Plan goal').first().click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Check fees')
  await page.getByLabel('Desired result').fill('Validate totals')
  await page.getByLabel('Success criteria').fill('Check results')
  await page.getByRole('switch', { name: /Allow Builder/ }).click()
  await button(page, 'Start goal').click()
  await expect(button(page, 'Retry start')).toBeVisible()
  await shot(page, 'unconfirmed')
  await page.reload()
  await nav(page)
  await button(page, 'Goal drafts').click()
  await expect(button(page, 'Edit Check fees')).toBeVisible()
  await shot(page, 'restored-draft')
  await button(page, 'Edit Check fees').click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await expect(page.getByRole('switch', { name: /Allow Builder/ })).toBeChecked()
  await expect(page.getByRole('switch', { name: 'Review Builder handoffs' })).toBeChecked()
  await page.getByRole('button', { name: /#general/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Check fees')
  await expect(page.getByRole('dialog')).not.toContainText('Excluded reply')
  await shot(page, 'restored-editor')
  expect(starts).toHaveLength(1)
  await button(page, 'Start goal').click()
  await expect(button(page, 'Open source thread')).toBeVisible()
  expect(starts).toHaveLength(2)
  expect(starts[0].draftRevision).toBeTruthy()
  expect(starts[1]).toEqual(starts[0])
  await button(page, 'Goal drafts').click()
  await expect(page.getByRole('dialog')).toContainText('0 of 30')
  await page.keyboard.press('Escape')
  await button(page, 'Open source thread').click()
  await expect(page.getByRole('article', { name: 'Delivery · Check fees' })).toHaveCount(1)
})
test('a second window launching a saved brief cannot erase local edits or start another job', async ({
  page,
  context,
}) => {
  await prepare(page)
  await button(page, 'Save draft').click()
  await open(page, 'Edge cases')
  await page.getByLabel('Desired result').fill('Local unsaved note')
  const other = await context.newPage()
  await other.goto(page.url())
  await nav(other)
  await open(other, 'Edge cases')
  await button(other, 'Start goal').click()
  await expect(
    other.locator('.goal-layout').getByRole('heading', { name: 'Edge cases', exact: true }),
  ).toHaveText('Edge cases')
  await expect(page.getByRole('alert')).toContainText('another window', { timeout: 15500 })
  await expect(page.getByLabel('Desired result')).toHaveValue('Local unsaved note')
  await expect(button(page, 'Start goal')).toBeDisabled()
  await shot(page, 'external-start')
})
test('Enter does not dispatch a writable draft, and agent changes require a fresh explicit choice', async ({
  page,
  baseURL,
}) => {
  let starts = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/goals') && r.postDataJSON().action === 'start') starts++
  })
  await prepare(page)
  await page.getByRole('switch', { name: /Allow Builder/ }).click()
  await page.getByLabel('Goal title').press('Enter')
  await button(page, 'Save draft').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await openView(page, 'Agents')
  // Two people can have the Builder role. Rename the one used by standard delivery.
  const state = await page.request.post('/api/state', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: {},
  })
  expect(state.ok()).toBeTruthy()
  const { library }: { library: RecordItem[] } = await state.json()
  const builder = library.find((row) => row.kind === 'Agents' && row.id === 'build')
  expect(builder).toBeDefined()
  await page.getByTitle('Configure ' + builder!.name, { exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill('Nova')
  await button(page, 'Save agent').click()
  await nav(page)
  await open(page, 'Edge cases')
  await expect(button(page, 'Start goal')).toBeDisabled()
  await expect(button(page, 'Save draft')).toBeDisabled()
  await shot(page, 'changed-team')
  await button(page, 'Select pipeline').click()
  await page.getByRole('option', { name: 'Standard delivery' }).click()
  await expect(page.getByRole('dialog')).toContainText('Nova')
  await expect(page.getByRole('switch', { name: /Allow Builder/ })).not.toBeChecked()
  await expect(button(page, 'Save draft')).toBeEnabled()
  expect(starts).toBe(0)
})
test('discarding a draft at capacity keeps the open editor and permits saving its exact contents', async ({
  page,
  request,
  baseURL,
}) => {
  await prepare(page)
  const post = async (path: string, data: unknown) => {
    const response = await request.post('/api/' + path, {
      data,
      headers: { Origin: baseURL!, 'X-Factory': '1' },
    })
    expect(response.status()).toBe(200)
    return response.json()
  }
  const { project: repo } = await post('info', {})
  for (let i = 0; i < 30; i++) {
    await post('goal-drafts', {
      action: 'save',
      id: crypto.randomUUID(),
      input: {
        repo,
        title: 'Earlier goal ' + i,
        instructions: 'No launch',
        checks: [],
        budget: 1,
        write: false,
      },
    })
  }
  await button(page, 'Save draft').click()
  await button(page, 'Manage drafts').click()
  await expect(page.getByText(/30 of 30 saved/)).toBeVisible()
  await button(page, 'Discard Earlier goal 0').click()
  await button(page, 'Keep draft').click()
  await expect(button(page, 'Discard Earlier goal 0')).toBeFocused()
  await button(page, 'Discard Earlier goal 0').click()
  await button(page, 'Discard draft').click()
  await expect(page.getByText(/29 of 30 saved/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('Desired result')).toHaveValue('Check the checkout.')
  await button(page, 'Save draft').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const rows = await post('goal-drafts', { action: 'list' })
  expect(rows).toHaveLength(30)
  expect(rows[0].input.title).toBe('Edge cases')
  expect(await post('goals', { action: 'list' })).toHaveLength(0)
})

test('removing a stale Team source preserves edited instructions without launching or deleting Team data', async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page.getByLabel('Team message').fill('Old observation')
  await button(page, 'Post').click()
  await button(page, 'Plan goal').click()
  await page.getByLabel('Goal title').fill('Stale context')
  await button(page, 'Save draft').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const post = async (path: string, data: unknown) => {
    const response = await request.post('/api/' + path, {
      data,
      headers: { Origin: baseURL!, 'X-Factory': '1' },
    })
    expect(response.status()).toBe(200)
    return response.json()
  }
  const original = await post('state', {})
  const updated = original.team.map((m: { body: string }) => ({
    ...m,
    body: 'Updated observation',
  }))
  await post('state', { key: 'team', value: updated })
  await page.reload()
  await nav(page)
  await open(page, 'Stale context')
  await page.getByLabel('Desired result').fill('Keep these edits')
  await button(page, 'Save draft').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await button(page, 'Remove Team context').click()
  await expect(page.getByLabel('Desired result')).toHaveValue('Keep these edits')
  await button(page, 'Save draft').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const [saved] = await post('goal-drafts', { action: 'list' })
  expect(saved.input.source).toBeUndefined()
  expect(saved.input.instructions).toBe('Keep these edits')
  expect((await post('state', {})).team).toEqual(updated)
  expect(await post('goals', { action: 'list' })).toHaveLength(0)
})

test('a lost save response does not launch, and the same brief can be retried without duplication', async ({
  page,
}) => {
  let attempts = 0
  await page.route('**/api/goal-drafts', async (r) => {
    if (r.request().postDataJSON().action === 'save' && ++attempts === 1) {
      const response = await r.fetch()
      expect(response.ok()).toBeTruthy()
      return r.abort()
    }
    return r.continue()
  })
  await prepare(page)
  await button(page, 'Save draft').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByLabel('Desired result')).toHaveValue('Check the checkout.')
  await button(page, 'Save draft').click()
  await button(page, 'Goal drafts').click()
  await expect(page.getByRole('dialog')).toContainText('1 of 30')
  await expect(button(page, 'Edit Edge cases')).toHaveCount(1)
  expect(attempts).toBe(2)
})
