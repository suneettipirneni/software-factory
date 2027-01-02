import { openView } from './fixtures/openView'
import { test, expect } from '@playwright/test'
test('history only reads on request, recovers from a stale selection and adds an editable commit reference', async ({
  page,
}) => {
  const hash = 'a'.repeat(40)
  const path = 'src/example.ts'
  const id = 'f'.repeat(64)
  const before = 'export const previousValue = 1\n'
  const after = 'export const revisedValue = 2\n'
  let calls = 0
  await page.route('**/api/source', (route) => {
    const query = route.request().postDataJSON()
    if (!query.id)
      return route.fulfill({
        json: { files: [{ path, id }], tracked: true, commands: [], limited: false },
      })
    expect(query.id).toBe(id)
    if (!query.history) return route.fulfill({ json: { name: path, contents: after } })
    calls++
    if (!query.selection)
      return route.fulfill({
        json: {
          head: hash,
          limited: false,
          commits: [{ hash, date: '2026-01-01', author: 'Fixture', subject: 'Fix regression' }],
        },
      })
    expect(query.selection).toEqual({ head: hash, hash })
    if (calls === 2) return route.fulfill({ status: 400, json: { error: 'History changed' } })
    return route.fulfill({ json: { hash, parent: 'b'.repeat(40), before, after } })
  })
  await page.goto('/')
  await openView(page, 'Codebase')
  const history = page.getByRole('button', { name: 'File history' })
  await expect(history).toBeEnabled()
  expect(calls).toBe(0)
  await page.getByLabel('Objective').fill('Check regression')
  await history.click()
  const modal = page.getByRole('dialog')
  const commit = modal.getByRole('button', { name: /Fix regression/ })
  await commit.click()
  await expect(modal.getByRole('alert')).toContainText('History changed')
  await modal.getByRole('button', { name: 'Reload history' }).click()
  await commit.click()
  await expect(modal.getByText('revisedValue', { exact: false }).first()).toBeVisible()
  await modal.getByRole('button', { name: 'Add commit to brief' }).click()
  const objective = page.getByLabel('Objective')
  await expect(objective).toHaveValue(
    /Check regression\nInvestigate local commit a{40} for "src\/example.ts"/,
  )
  await expect(objective).toBeEditable()
  await expect(page.getByTitle('Open ' + path, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Prepare session' }).click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(
    /Investigate local commit a{40}/,
  )
  await expect(page.getByLabel('Instructions', { exact: true })).not.toHaveValue(
    /revisedValue|Fix regression/,
  )
})
