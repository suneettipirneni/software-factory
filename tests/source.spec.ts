import { openView } from './fixtures/openView'
import { test, expect } from '@playwright/test'

test('jump between pinned files and ranges without clearing the brief at phone widths', async ({
  page,
}) => {
  await page.goto('/')
  await openView(page, 'Codebase')
  await page.getByRole('button', { name: 'Add file', exact: true }).click()
  await page.getByLabel('Objective').fill('Inspect the dependencies')
  await page.keyboard.press('Control+p')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox').fill('package.json:10-12')
  await dialog.getByRole('combobox').press('Enter')
  await expect(page.locator('.source-grid article header code')).toHaveText('package.json#L10-L12')
  await page.getByRole('button', { name: 'Add L10-L12', exact: true }).click()
  await page.getByTitle('Wrap lines', { exact: true }).click()
  await expect(page.getByTitle('Wrap lines', { exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await page.setViewportSize({ width: 390, height: 740 })
  const panels = page.getByRole('group', { name: 'Source panels' })
  await panels.getByText('Brief').click()
  await expect(page.getByLabel('Objective')).toHaveValue('Inspect the dependencies')
  await page.getByTitle('Open README.md', { exact: true }).click()
  await expect(page.locator('.source-grid article header code')).toHaveText('README.md')
  await panels.getByText('Brief').click()
  await page.getByTitle('Open package.json#L10-L12', { exact: true }).click()
  await expect(page.locator('.source-scroll [data-line="10"]').first()).toBeInViewport()
  await panels.getByText('Brief').click()
  await page.getByTitle('Remove README.md', { exact: true }).click()
  await expect(page.locator('.pinned-source')).toHaveCount(1)
  await expect(page.getByLabel('Objective')).toHaveValue('Inspect the dependencies')
})
