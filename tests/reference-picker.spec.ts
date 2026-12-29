import { test, expect } from '@playwright/test'
import { join } from 'node:path'
import type { RecordItem } from '../shared/contracts'
import type { Task } from '../src/tasks/types'

test('recommendations, search and preview keep attachments explicit in a queued draft', async ({
  page,
}) => {
  const repo = 'shop/web'
  const task: Task = {
    id: 720,
    title: 'Audit refunds',
    repo,
    branch: 'main',
    source: 'Local',
    stage: 'Queued',
    seconds: 0,
    agent: 'Codex',
    profile: 'Builder',
    entries: [{ kind: 'user', text: 'Validate checkout totals' }],
    references: ['gone'],
  }
  const library: RecordItem[] = [
    { kind: 'Agents', name: 'Builder', id: 'build', body: 'Verify changes' },
    { kind: 'Knowledge', name: 'Review standards', id: 'global', body: 'Use keyboard controls.' },
    {
      kind: 'Knowledge',
      id: 'refunds',
      name: 'Refund policy',
      repo,
      body: 'Verify refunds on the ledger.\n' + 'long/path/'.repeat(80),
      history: [{ name: 'Refund policy', body: 'Obsolete instructions' }],
      savedAt: Date.UTC(2025, 4, 15),
    },
    { kind: 'Knowledge', id: 'other', name: 'Foreign note', repo: 'shop/api', body: 'Refunds' },
  ]
  let launches = 0
  await page.route('**/api/start', (route) => {
    launches++
    return route.abort()
  })
  await page.route('**/api/state', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().key ? { revision: '1' } : { tasks: [task], library },
    }),
  )
  await page.goto('/')
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByRole('button', { name: /Audit refunds SF-720/ }).click()
  await page.getByRole('button', { name: 'Review and launch' }).click()

  const dialog = page.getByRole('dialog', { name: 'New session' })
  const picker = dialog.locator('.reference-picker')
  const search = picker.getByRole('searchbox', { name: 'Search references' })
  const button = (name: string) => picker.getByRole('button', { name, exact: true })
  const policy = picker.getByRole('checkbox', { name: 'Refund policy', exact: true })
  await button('Remove unavailable reference gone').click()
  await expect(picker.getByRole('checkbox')).toHaveCount(2)
  await expect(picker.locator('.reference-row').first()).toContainText('Suggested')
  await expect(picker).not.toContainText('Foreign note')
  await expect(policy).not.toBeChecked()
  await button('Preview Refund policy').click()
  const preview = picker.getByRole('region', { name: 'Refund policy preview' })
  await expect(preview).toContainText('shop/web · v2')
  await expect(preview).not.toContainText('Obsolete instructions')
  await expect(picker.locator('time')).toHaveAttribute('datetime', /2025-05-15/)
  await expect(policy).not.toBeChecked()

  await page.setViewportSize({ width: 320, height: 780 })
  await preview.scrollIntoViewIfNeeded()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, '04-picker.png') })
  for (const item of [picker, picker.locator('.reference-list'), preview]) {
    expect(await item.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
  await search.fill('keyboard')
  await search.press('Enter')
  await expect(policy).toHaveCount(0)
  await picker.getByText('Review standards', { exact: true }).click()
  await search.fill('nonexistent')
  await expect(picker).toContainText('No matching references')
  await button('Selected 1 reference').click()
  const standards = picker.getByRole('checkbox', { name: 'Review standards', exact: true })
  await expect(standards).toBeChecked()
  await standards.click()
  await expect(picker).toContainText('No references selected.')
  await button('All 2 references').click()
  await expect(policy).not.toBeChecked()
  await search.fill('ledger')
  await button('Clear reference search').click()
  await expect(search).toBeFocused()
  await expect(picker.getByRole('checkbox')).toHaveCount(2)
  expect(launches).toBe(0)
})
