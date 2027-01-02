import { openView } from './fixtures/openView'
import { test, expect, type Page } from '@playwright/test'
import type { PullPatch } from '../shared/github'
const repo = 'org/web'
const pulls = ['Alpha', 'Beta'].map((title, i) => ({
  number: i + 1,
  title,
  body: title + ' body',
  headRefOid: String(i + 1).repeat(40),
  labels: [],
  url: 'https://github.com/' + repo + '/pull/' + (i + 1),
}))
function snapshot(pull: number, version = 1): PullPatch {
  const pr = pulls[pull - 1]
  const patch = ['first', 'second']
    .map((name) => {
      const path = pr.title + '/' + name + '.ts'
      return [
        'diff --git a/' + path + ' b/' + path,
        '--- a/' + path,
        '+++ b/' + path,
        '@@ -1 +1 @@',
        '-old',
        '+' + pr.title + '-' + name + '-' + version,
        '',
      ].join('\n')
    })
    .join('')
  return {
    repo,
    pull,
    head: pr.headRefOid,
    base: 'a'.repeat(40),
    revision: String(version).repeat(64),
    total: 3,
    patch,
  }
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function prepare(page: Page, get: (pull: number) => Promise<PullPatch>) {
  await page.route('**/api/github', async (route) => {
    const body = route.request().postDataJSON()
    if (!body.pull)
      return route.fulfill({ json: { repo, pulls, issues: [], runs: [], unavailable: [] } })
    expect(body).toEqual({ repo, pull: body.pull, head: pulls[body.pull - 1].headRefOid })
    return route.fulfill({ json: await get(body.pull) })
  })
  await page.goto('/')
  await openView(page, 'GitHub')
  await button(page, 'Connect').click()
  await button(page, 'View patch').click()
}
test('file review filters, keeps viewed marks per exact patch, and scopes the editable draft', async ({
  page,
}) => {
  let version = 1
  await prepare(page, async (pull) => snapshot(pull, version))
  const viewer = page.locator('.gh-patch')
  await expect(viewer).toContainText('Partial coverage')
  await button(page, 'Viewed').click()
  await expect(viewer).toContainText('1/2 viewed')
  await button(page, 'Unviewed').click()
  await expect(viewer.locator('.change-reader header')).toContainText('second.ts')
  await button(page, 'Description').click()
  await button(page, 'View patch').click()
  await expect(viewer).toContainText('1/2 viewed')
  version = 2
  await button(page, 'Reload patch').click()
  await expect(viewer).toContainText('0/2 viewed')
  await button(page, 'Next file').click()
  await expect(viewer.locator('.change-reader header')).toContainText('second.ts')
  await viewer.getByTitle('Show raw patch').click()
  await expect(viewer.locator('pre')).toContainText('Alpha-second-2')
  await page.getByLabel('Select Alpha/second.ts').check()
  await page.getByLabel('Filter changed files').fill('first')
  await expect(viewer).toContainText('1 selected outside the filter')
  await button(page, 'Draft file review (1)').click()
  const input = page.getByLabel('Instructions', { exact: true })
  await expect(input).toBeEditable()
  await expect(input).toHaveValue(/Alpha-second-2/)
  await expect(input).toHaveValue(/Partial file coverage/)
  await expect(input).not.toHaveValue(/Alpha-first|Beta/)
})
test('a changed patch is stale even when the PR head is unchanged', async ({ page }) => {
  let version = 0
  await prepare(page, async (pull) => snapshot(pull, ++version))
  await page.getByLabel('Select Alpha/first.ts').check()
  await button(page, 'Draft file review (1)').click()
  await expect(page.getByText(/Patch revision changed/)).toBeVisible()
  await expect(page.getByLabel('Session title', { exact: true })).toHaveCount(0)
  await expect(page.locator('.gh-diff')).toHaveCount(0)
})
for (const phase of ['load', 'verify'] as const)
  test('switching PR during patch ' + phase + ' discards late results', async ({ page }) => {
    let resolve!: () => void
    const pending = new Promise<void>((r) => {
      resolve = r
    })
    let calls = 0
    await prepare(page, async (pull) => {
      if (pull === 1 && ++calls === (phase === 'load' ? 1 : 2)) await pending
      return snapshot(pull)
    })
    if (phase === 'verify') {
      await page.getByLabel('Select Alpha/first.ts').check()
      await button(page, 'Draft file review (1)').click()
      await expect(button(page, 'Cancel verification')).toBeVisible()
    } else await expect(button(page, 'Cancel patch load')).toBeVisible()
    await page.locator('.gh-list').getByRole('button', { name: /Beta/ }).click()
    await button(page, 'View patch').click()
    await expect(page.getByLabel('Select Beta/first.ts')).not.toBeChecked()
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/api/github') && r.request().postDataJSON().pull === 1,
    )
    resolve()
    await (await response).finished()
    await expect(page.locator('.gh-patch')).not.toContainText('Alpha')
    await expect(button(page, 'Draft file review (0)')).toBeDisabled()
    await expect(page.getByLabel('Session title', { exact: true })).toHaveCount(0)
    await page.getByLabel('Select Beta/first.ts').check()
    await button(page, 'Draft file review (1)').click()
    await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(/Beta-first-1/)
    await expect(page.getByLabel('Instructions', { exact: true })).not.toHaveValue(/Alpha/)
  })
