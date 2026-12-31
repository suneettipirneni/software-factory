import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test('triage the filtered set and retain metadata between board and list', async ({
  page,
}, info) => {
  await page.goto('/')
  await page.getByTitle('Board', { exact: true }).click()
  const board = page.getByRole('region', { name: 'Issue board' })
  const dialog = page.getByRole('dialog')
  const field = (name: string) => dialog.getByLabel(name, { exact: true })
  for (const [title, label] of [
    ['Restore the checkout draft', 'needs review'],
    ['Keep inventory in sync', 'needs review'],
    ['Polish the welcome screen', 'design'],
  ]) {
    await board.getByText('New issue').click()
    await field('Issue title').fill(title)
    await field('Labels').fill(label)
    await field('Milestone').fill('Launch')
    await dialog.getByRole('button', { name: 'Create issue' }).click()
    await expect(board.getByText(title)).toBeVisible()
  }
  await board.getByLabel('List view').click()
  const search = board.getByLabel('Search issues')
  await search.fill('label:"needs review" is:open')
  const all = board.getByLabel('Select all visible issues')
  await all.check()
  await expect(board.getByText('2 selected')).toBeVisible()
  await search.fill('draft')
  await expect(board.getByLabel('Bulk edit')).toHaveCount(0)
  await search.fill('label:"needs review"')
  await all.check()
  await board.getByLabel('Bulk edit').selectOption({ label: 'high' })
  await board.getByText('Apply', { exact: true }).click()
  await expect(board.getByText('high', { exact: true })).toHaveCount(2)
  await search.clear()
  await expect(board.getByText('medium', { exact: true })).toHaveCount(1)
  await board.getByLabel('Sort issues').selectOption('priority')
  await expect(board.locator('.kb-line').first()).toContainText('high')
  await page.screenshot({ path: info.outputPath('list.png') })
  await page.setViewportSize({ width: 320, height: 720 })
  await all.check()
  await expect(board.getByText('3 selected')).toBeVisible()
  await page.screenshot({ path: info.outputPath('small.png') })
  for (const e of await board.locator('.kb-views,.kb-table,.kb-table-head,.kb-line').all())
    expect(await e.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1)
  await board.getByLabel('Bulk edit').selectOption({ label: 'Done' })
  await board.getByText('Apply', { exact: true }).click()
  await expect(board.getByRole('button', { name: /closed\s*3/i })).toBeVisible()
  await board.getByRole('button', { name: /open\s*0/i }).click()
  await expect(board.getByText('No matching issues')).toBeVisible()
  await board.getByText('Clear search and filters').click()
  await board.getByLabel('Board view').click()
  await expect(board.getByRole('region', { name: 'Done' }).locator('.kb-card')).toHaveCount(3)
})
