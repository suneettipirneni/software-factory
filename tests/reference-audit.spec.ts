import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import { join } from 'node:path'
import type { RecordItem } from '../shared/contracts'

test('queued knowledge requires a fresh decision, with the original prompt available after reload', async ({
  page,
  baseURL,
}) => {
  const headers = { Origin: baseURL!, 'X-Factory': '1' }
  const api = async (path: string, data: unknown = {}) => {
    const r = await page.request.post('/api/' + path, { data, headers })
    expect(r.ok()).toBeTruthy()
    return r.json()
  }
  const { project: repo } = await api('info')
  const note = {
    id: 'pin',
    kind: 'Knowledge',
    name: 'Ledger policy',
    repo,
    body: 'Clamp overpayments to zero. 🧾',
    savedAt: 1730500000000,
  } as const
  const agent = { id: 'builder', kind: 'Agents', name: 'Builder', body: 'Check the work.' } as const
  const library = (n: RecordItem) =>
    api('state', {
      key: 'library',
      value: [agent, n, { ...note, id: 'hidden', repo: 'elsewhere', name: 'Hidden ledger' }],
    })
  await library(note)
  const shot = async (name: string) => {
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
  }
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const starts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.postDataJSON().prompt)
  })
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Inspect ledger totals')
  await expect(page.getByText('Suggested', { exact: true })).toBeVisible()
  await expect(page.getByText('Hidden ledger')).toHaveCount(0)
  const checkbox = page.getByRole('checkbox', { name: 'Ledger policy' })
  await expect(checkbox).not.toBeChecked()
  await checkbox.click()
  await btn('Add to queue').click()
  await expect(btn('Review and launch')).toBeVisible()
  await expect
    .poll(async () => (await api('state')).tasks[0]?.referenceReceipts?.[0]?.version)
    .toBe(1)
  const next = {
    ...note,
    body: 'Report overpayments separately.',
    savedAt: 1740500000000,
    history: [note],
  }
  await library(next)
  await page.reload()
  await page.getByTitle('Reports', { exact: true }).click()
  await page.getByRole('tab', { name: 'Queue', exact: true }).click()
  await expect(page.getByLabel('Select Inspect ledger totals')).toBeDisabled()
  await page.locator('.queue-item').getByText('Inspect ledger totals').click()
  await btn('Session references').click()
  await expect(page.getByRole('dialog')).toContainText('Current version')
  await expect(page.locator('diffs-container').first()).toBeVisible()
  await shot('01-compare')
  await page.getByRole('tab', { name: 'Queued', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText(note.body)
  await page.keyboard.press('Escape')
  await btn('Review and launch').click()
  await expect(btn('Run with Codex')).toBeDisabled()
  await expect(page.getByText('Review updated knowledge')).toBeVisible()
  await btn('Compare references').click()
  await page.getByRole('tab', { name: 'Current', exact: true }).click()
  await expect(page.getByRole('tabpanel', { name: 'Current' })).toContainText(next.body)
  await page.keyboard.press('Escape')
  await page.getByRole('checkbox', { name: 'Use current versions' }).click()
  await expect(btn('Run with Codex')).toBeInViewport({ ratio: 1 })
  await shot('02-review')
  expect(starts).toHaveLength(0)
  await btn('Run with Codex').click()
  await expect(page.locator('.inspector .status')).toContainText('In review', { timeout: 15000 })
  expect(starts).toHaveLength(1)
  expect(starts[0]).toContain(next.body)
  expect(starts[0]).not.toContain(note.body)
  await btn('Session references').click()
  await expect(page.getByRole('dialog')).toContainText(next.body)
  await shot('03-receipt')
})

test('a rejected launch can refresh changed knowledge without losing a new brief or silently spending a turn', async ({
  page,
  baseURL,
}) => {
  const api = async (path: string, data: unknown = {}) => {
    const response = await page.request.post('/api/' + path, {
      headers: { Origin: baseURL!, 'X-Factory': '1' },
      data,
    })
    expect(response.ok()).toBeTruthy()
    return response.json()
  }
  const { project: repo } = await api('info')
  const note = {
    kind: 'Knowledge',
    name: 'Discount boundaries',
    body: 'Check negative totals.',
    id: 'discount',
    repo,
    savedAt: Date.UTC(2026, 11, 14),
  }
  const builder = { kind: 'Agents', name: 'Builder', body: 'Check the ledger.', id: 'build' }
  const lead = { kind: 'Agents', name: 'Lead', body: 'Plan', id: 'lead' }
  const save = (row: typeof note & { history?: (typeof note)[] }, agent = builder) =>
    api('state', { key: 'library', value: [agent, lead, row] })
  await save(note)
  await api('state', { key: 'tasks', value: [] })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.getByLabel('New session', { exact: true }).click()
  const title = page.getByLabel('Session title')
  const instructions = page.getByPlaceholder(/Add requirements/)
  await title.fill('Overpayment validation')
  await instructions.fill('Keep this unsaved brief.')
  await page.getByRole('checkbox', { name: note.name }).click()
  const next = {
    ...note,
    body: 'Verify discount limits.',
    history: [note],
    savedAt: Date.UTC(2026, 11, 28),
  }
  await save(next)
  await button('Run with Codex').click()
  await expect(page.getByText(/Knowledge reference changed/)).toBeVisible()
  expect((await api('state')).tasks).toHaveLength(0)
  const refresh = button('Refresh references')
  await expect(refresh).toBeFocused()
  await save(next, { ...builder, body: 'Different agent instructions' })
  await refresh.click()
  await expect(page.getByText(/Agents, playbooks or automations/)).toBeVisible()
  await save(next)
  await refresh.click()
  await expect(page.getByText('Review updated knowledge')).toBeVisible()
  await expect(page.locator('.reference-review')).toBeFocused()
  await expect(title).toHaveValue('Overpayment validation')
  await expect(instructions).toHaveValue('Keep this unsaved brief.')
  await expect(button('Run with Codex')).toBeDisabled()
  await page.setViewportSize({ width: 320, height: 780 })
  const alert = page.locator('.reference-review')
  await alert.scrollIntoViewIfNeeded()
  await expect(button('Run with Codex')).toBeInViewport({ ratio: 1 })
  await expect(button('Add to queue')).toBeInViewport({ ratio: 1 })
  const fields = await page.locator('.session-fields').boundingBox()
  const footer = await page.locator('.launch-row').boundingBox()
  expect(fields!.y + fields!.height).toBeLessThanOrEqual(footer!.y + 1)
  await expect
    .poll(() => alert.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, '06-refresh.png') })
  await button('Compare references').click()
  const dialog = page.getByRole('dialog', { name: 'Session references' })
  await expect(dialog.locator('diffs-container')).toBeVisible()
  await expect
    .poll(() => dialog.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, '07-compare.png') })
  await page.getByRole('tab', { name: 'Original', exact: true }).click()
  await expect(dialog).toContainText(note.body)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('checkbox', { name: 'Use current versions' }).click()
  expect((await api('state')).tasks).toHaveLength(0)
  await button('Run with Codex').click()
  await expect(page.locator('.inspector .status')).toContainText('In review', { timeout: 15000 })
  const { tasks } = await api('state')
  expect(tasks).toHaveLength(1)
  expect(tasks[0].entries[0].text).toContain(next.body)
  expect(tasks[0].entries[0].text).not.toContain(note.body)
  expect(tasks[0].entries[0].text).toContain('Keep this unsaved brief.')
  expect(tasks[0].referenceReceipts[0].version).toBe(2)
})

test('batch launch submits the exact reviewed brief and receipt from the queue', async ({
  page,
  baseURL,
}) => {
  const headers = { Origin: baseURL!, 'X-Factory': '1' }
  const api = async (data: unknown = {}) => {
    const response = await page.request.post('/api/state', { data, headers })
    expect(response.ok()).toBe(true)
    return response.json()
  }
  const project = (await (await page.request.post('/api/info', { data: {}, headers })).json())
    .project
  const note = {
    id: 'terms',
    kind: 'Knowledge',
    repo: project,
    name: 'Money rounding',
    body: 'Use integer cents. 🪙',
  }
  await api({ key: 'tasks', value: [] })
  await api({
    key: 'library',
    value: [note, { kind: 'Agents', name: 'Builder', id: 'build', body: 'Check this.' }],
  })
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Inspect money rounding')
  await page.getByRole('checkbox', { name: note.name }).click()
  await page.getByRole('button', { name: 'Add to queue' }).click()
  await expect.poll(async () => (await api()).tasks[0]?.stage).toBe('Queued')
  const queued = (await api()).tasks[0]
  await page.getByTitle('Reports', { exact: true }).click()
  await page.getByRole('tab', { name: 'Queue', exact: true }).click()
  await page.getByLabel('Select Inspect money rounding').click()
  await page.getByRole('button', { name: 'Run selected · 1' }).click()
  await expect(page.getByRole('dialog').locator('pre')).toContainText(note.body)
  const sent = page.waitForRequest('**/api/start')
  await page.getByRole('button', { name: 'Start 1 read-only sessions' }).click()
  const payload = (await sent).postDataJSON()
  expect(payload.prompt).toBe(queued.entries[0].text)
  expect(payload.session.referenceReceipts).toEqual(queued.referenceReceipts)
  await expect(page.locator('.inspector .status')).toContainText('In review', { timeout: 15000 })
  await expect.poll(async () => (await api()).tasks[0]?.outcome).toBe('completed')
})
