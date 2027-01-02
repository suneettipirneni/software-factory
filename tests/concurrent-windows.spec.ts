import { expect, test, type Page } from '@playwright/test'

import { loadWindows } from './fixtures/windows'

async function addLabel(page: Page, name: string) {
  await page.getByTitle('Repository', { exact: true }).click()
  await page.getByRole('menuitem', { name: 'Add session filter' }).click()
  await page.getByLabel('Filter name').fill(name)
  const write = page.waitForResponse(
    (r) => r.url().endsWith('/api/state') && r.request().postDataJSON().key === 'projects',
  )
  await page.getByText('Save filter', { exact: true }).click()
  return (await write).status()
}
test('stale project selection can be recovered without overwriting another tab', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  const nonce = Date.now()
  const first = 'core-' + nonce,
    second = 'infra-' + nonce
  await loadWindows(page, other)
  expect(await addLabel(page, first)).toBe(200)
  expect(await addLabel(other, second)).toBe(409)
  const dialog = other.getByRole('dialog', { name: 'Workspace changed' })
  await expect(dialog).toContainText('1 local · 1 saved elsewhere')
  const download = other.waitForEvent('download')
  await dialog.getByText('Download local copy').click()
  const body = JSON.parse(
    await (await import('node:fs/promises')).readFile(await (await download).path(), 'utf8'),
  )
  expect(body.projects).toContain(second)
  expect(body.projects).not.toContain(first)
  await Promise.all([
    other.waitForEvent('domcontentloaded', { timeout: 20000 }),
    dialog.getByText('Keep both and reload').click(),
  ])
  await other.getByTitle('Repository', { exact: true }).click()
  for (const label of [first, second])
    await expect(other.getByRole('menuitem', { name: label })).toBeVisible()
})

test('conflicting preferences require explicit discard and preserve the saved choice', async ({
  page,
  context,
  baseURL,
}) => {
  const seed = await page.request.post('/api/state', {
    headers: { Origin: new URL(baseURL!).origin, 'X-Factory': '1' },
    data: { key: 'preferences', value: ['Factory'] },
  })
  expect(seed.ok()).toBeTruthy()
  const other = await context.newPage()
  await loadWindows(page, other)
  async function choose(tab: Page, skin: string) {
    const saved = tab.waitForResponse(
      (r) => r.url().endsWith('/api/state') && r.request().postDataJSON().key === 'preferences',
    )
    await tab.getByTitle(skin, { exact: true }).click()
    return (await saved).status()
  }
  expect(await choose(page, 'Kitchen')).toBe(200)
  expect(await choose(other, 'Studio')).toBe(409)
  const dialog = other.getByRole('dialog', { name: 'Workspace changed' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Keep both and reload')).toHaveCount(0)
  await dialog.getByText('Use saved version').click()
  await dialog.getByText('Cancel').click()
  await expect(dialog.getByText('Discard and reload')).toHaveCount(0)
  await dialog.getByText('Use saved version').click()
  await Promise.all([
    other.waitForEvent('domcontentloaded', { timeout: 20000 }),
    dialog.getByText('Discard and reload').click(),
  ])
  await expect(other.getByTitle('Kitchen', { exact: true })).toHaveAttribute('data-state', 'on')
})
