import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { join } from 'node:path'
import type { RepairInboxRow } from '../shared/repairInbox'
import type { RepairProgress } from '../shared/repairProgress'

const titles = [
  'Prevent duplicate invoices',
  'Keep the retry queue bounded',
  'Add a keyboard shortcut for file search',
  'Fix price rounding on refunds',
  'Handle an interrupted checkout',
  'Restore cached results',
  'Hide archived releases',
  'Make the empty state accessible',
  'Update release notes',
  'Preserve selected files',
  'Repair subscription renewal',
  'Reduce boot time',
  'Enforce daily limits',
]
const progress: RepairProgress[] = [
  { phase: 'working', role: 'Tester', cycle: 2, completed: 5, turns: 7, checks: 3 },
  { phase: 'approval', role: 'Builder', cycle: 1, completed: 1, turns: 7, checks: 2 },
  { phase: 'draft', checks: 3 },
  { phase: 'review', cycle: 1, completed: 4, checks: 3, verified: 2, unresolved: 1 },
  { phase: 'interrupted', role: 'Builder', cycle: 1, completed: 1, turns: 7 },
  {
    phase: 'approved',
    cycle: 1,
    completed: 4,
    checks: 3,
    verified: 3,
    unresolved: 0,
    included: 1,
    revision: 'deaf' + '1'.repeat(60),
  },
  { phase: 'paused' },
  { phase: 'discarded' },
  { phase: 'unavailable' },
  { phase: 'stopped' },
  { phase: 'exhausted' },
  { phase: 'blocked' },
  { phase: 'approval' },
]
function items(project: string): RepairInboxRow[] {
  return titles.map((title, i) => ({
    channel: i === 8 ? undefined : ['payments', 'engineering', 'review'][i % 3],
    progress: progress[i],
    receipt: {
      title,
      project,
      updated: 100 - i,
      id: '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
      phase: 'ready',
      root: 'branch-' + String(i + 1).padStart(32, '0'),
      branch: 'fix/' + title.toLowerCase().replaceAll(' ', '-'),
      target: String(i + 1).padStart(24, '0'),
      digest: 'd'.repeat(64),
      head: 'a'.repeat(40),
    },
  }))
}
async function audit(page: Page, name: string) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(result.violations.map((v) => [v.id, v.nodes[0]?.failureSummary])).toEqual([])
  const dialog = page.getByRole('dialog', { name: 'Project fixes' })
  expect(
    await dialog.evaluate(
      (el) =>
        [
          el,
          ...el.querySelectorAll('.project-fixes-body,.project-fixes-results,.project-fix'),
        ].filter((n) => n.scrollWidth > n.clientWidth + 1).length,
    ),
  ).toBe(0)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
}

test('Project fixes prioritizes approvals and preserves filters through paging, outages and retry', async ({
  page,
}) => {
  let offline = false
  const cursors: unknown[] = []
  await page.route('**/api/repairs', async (route) => {
    const { action, project, before } = route.request().postDataJSON()
    expect(action).toBe('inbox')
    const rows = items(project)
    cursors.push(before)
    if (offline) return route.fulfill({ status: 503, json: { error: 'offline' } })
    const { updated, id } = rows[11].receipt
    if (before) expect(before).toEqual({ updated, id })
    await route.fulfill({
      json: before ? { rows: rows.slice(12) } : { rows: rows.slice(0, 12), next: { updated, id } },
    })
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.getByTitle('Team', { exact: true }).click()
  await button('Project fixes').click()
  const dialog = page.getByRole('dialog', { name: 'Project fixes' })
  const search = dialog.getByRole('searchbox')
  await expect(search).toBeFocused()
  const cards = dialog.getByRole('article')
  await expect(cards).toHaveCount(12)
  await expect(cards.first()).toContainText(titles[1])
  await expect(
    cards.filter({ hasText: titles[7] }).getByRole('button', { name: 'Open fix' }),
  ).toHaveCount(0)
  await expect(cards.filter({ hasText: titles[8] }).getByRole('button')).toHaveCount(0)
  await audit(page, 'fixes')
  await dialog.getByRole('radio', { name: 'Needs you' }).click()
  await search.fill('daily limits')
  await expect(dialog).toContainText('No matching fixes')
  await button('Load next 12').click()
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText(titles[12])
  await button('Refresh project fixes').click()
  await expect(dialog).toContainText('1 of 13 fixes')
  expect(cursors.slice(0, 4)).toEqual([undefined, cursors[1], undefined, cursors[1]])
  await page.setViewportSize({ width: 320, height: 740 })
  await search.fill('')
  await expect(cards.first()).toContainText('Builder approval needed')
  await audit(page, 'fixes-narrow')
  await search.fill('bounded')
  offline = true
  await button('Refresh project fixes').click()
  await expect(dialog.getByRole('alert')).toContainText('load project fixes')
  await expect(cards).toHaveCount(0)
  await audit(page, 'fixes-retry')
  offline = false
  await dialog.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(search).toHaveValue('bounded')
  await expect(cards).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(button('Project fixes')).toBeFocused()
})

test('closing a project fix while it is opening cancels a late switch', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let attempts = 0
  let targetReads = 0
  await page.route('**/api/info', async (route) => {
    if (route.request().headers()['x-factory-workspace']?.length === 24) targetReads++
    await route.continue()
  })
  await page.route('**/api/repairs', async (route) => {
    const data = route.request().postDataJSON()
    if (data.action === 'inbox')
      return route.fulfill({ json: { rows: items(data.project).slice(0, 1) } })
    attempts++
    await held
    await route.fulfill({ json: { target: '1'.padStart(24, '0') } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Team inbox', exact: true }).click()
  await page.getByRole('button', { name: 'Project fixes', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Project fixes' })
  const open = dialog.getByRole('button', { name: 'Open fix' })
  try {
    await open.click()
    await expect.poll(() => attempts).toBe(1)
    await expect(open).toHaveAttribute('aria-disabled', 'true')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  } finally {
    release()
  }
  await page.getByRole('button', { name: 'Team inbox', exact: true }).click()
  await page.getByRole('button', { name: 'Project fixes', exact: true }).click()
  await expect(open).toHaveAttribute('aria-disabled', 'false')
  expect(attempts).toBe(1)
  expect(targetReads).toBe(0)
})

test('dismissing Open during a pending draft save never activates a dormant worktree', async ({
  page,
}) => {
  const target = items('local/site')[0].receipt
  if (target.phase !== 'ready') throw Error()
  const touches: string[] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/state', async (route) => {
    if (route.request().postDataJSON().key === 'teamDrafts') await gate
    await route.continue()
  })
  await page.route('**/api/repairs', async (route) => {
    const { action, project } = route.request().postDataJSON()
    if (action === 'open') touches.push('opened')
    await route.fulfill({
      json: action === 'inbox' ? { rows: items(project).slice(0, 1) } : { target: target.target },
    })
  })
  await page.route('**/api/info', async (route) => {
    if (route.request().headers()['x-factory-workspace'] !== target.target) return route.continue()
    touches.push('activated')
    await route.fulfill({ json: {} })
  })
  await page.addInitScript(() => localStorage.setItem('factory.skipWelcome', '1'))
  await page.goto('/')
  // SwiftShader can still be compiling the initial scene during navigation.
  await expect(page.locator('.floor.ready')).toBeVisible({ timeout: 25000 })
  await page.getByTitle('Team', { exact: true }).click()
  const composer = page.getByLabel('Team message', { exact: true })
  const saving = page.waitForRequest(
    (r) => r.url().endsWith('/api/state') && r.postDataJSON().key === 'teamDrafts',
  )
  await composer.fill('Pending review note')
  await saving
  try {
    await page.getByRole('button', { name: 'Project fixes', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Project fixes' })
    await dialog.getByRole('button', { name: 'Open fix' }).click()
    await expect(dialog).toContainText('Opening fix')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  } finally {
    release()
  }
  await page.evaluate(() =>
    (window as unknown as { __factoryFlushWrites: () => Promise<void> }).__factoryFlushWrites(),
  )
  await composer.fill('')
  await page.evaluate(() =>
    (window as unknown as { __factoryFlushWrites: () => Promise<void> }).__factoryFlushWrites(),
  )
  expect(touches).toEqual([])
})

test('Channels and the conversation stay reachable across narrow split transitions', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const channel = page.locator('.team-channels')
  const thread = page.locator('.thread-workspace')
  const fixes = channel.getByRole('button', { name: 'Project fixes', exact: true })
  for (const width of [320, 1024, 1440, 640]) {
    await page.setViewportSize({ width, height: 740 })
    await expect
      .poll(
        async () => {
          const bar = await channel.boundingBox()
          const pane = await thread.boundingBox()
          if (!bar || !pane) return false
          return pane.y >= bar.y + bar.height - 1 || pane.x >= bar.x + bar.width - 1
        },
        { timeout: 3000 },
      )
      .toBe(true)
    await fixes.click({ timeout: 3500 })
    await expect(page.getByRole('dialog', { name: 'Project fixes' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(fixes).toBeFocused()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/team-' + width + '.png' })
  }
})
