import { openView } from './fixtures/openView'
import { test, expect } from '@playwright/test'
test('multi-issue briefs preserve filtered selections and reset when connecting another repository', async ({
  page,
}) => {
  let starts = 0
  await page.route('**/api/start', (r) => {
    starts++
    return r.abort()
  })
  await page.route('**/api/github', (r) => {
    const repo = r.request().postDataJSON().repo || 'org/a'
    const issues = [1, 11].map((number) => ({
      number,
      title: 'Bug ' + number,
      author: null,
      labels: [],
      body: repo + ' symptom ' + number,
      assignees: number === 1 ? [{ login: 'Sam' }] : [],
    }))
    return r.fulfill({ json: { repo, issues, pulls: [], runs: [], unavailable: [] } })
  })
  await page.goto('/')
  await openView(page, 'GitHub')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Connect').click()
  await page.getByRole('tab', { name: 'Issues' }).click()
  await page.getByLabel('Select issue #1', { exact: true }).click()
  await page.getByLabel('Search GitHub').fill('#11')
  await page.getByLabel('Select issue #11', { exact: true }).click()
  await button('Draft investigation').click()
  const brief = page.getByLabel('Instructions', { exact: true })
  await expect(brief).toBeEditable()
  await expect(brief).toHaveValue(/org\/a\/issues\/1\n[\s\S]*org\/a\/issues\/11\n/)
  await page.keyboard.press('Escape')
  await page.getByLabel('GitHub repository').fill('org/b')
  await expect(button('Draft investigation')).toBeDisabled()
  await button('Connect').click()
  await expect(button('Draft investigation')).toHaveCount(0)
  await expect(page.getByLabel('Select issue #1', { exact: true })).not.toBeChecked()
  await expect(page.locator('.gh-item-title a')).toHaveAttribute(
    'href',
    'https://github.com/org/b/issues/1',
  )
  expect(starts).toBe(0)
})
