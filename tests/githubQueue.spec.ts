import { openView } from './fixtures/openView'
import { test, expect } from '@playwright/test'

test('PR presets retain context across an exact failed run jump and filtering stays local', async ({
  page,
}) => {
  const repo = 'org/web'
  const pulls = [1, 11].map((number) => ({
    number,
    title: 'Cache update ' + number,
    author: { login: 'lee' },
    labels: [],
    body: 'Cache diagnostics',
    url: 'https://github.com/' + repo + '/pull/' + number,
    updatedAt: '2026-01-01T12:00:00Z',
    headRefOid: String(number).padStart(40, '0'),
    reviewDecision: 'REVIEW_REQUIRED',
  }))
  const runs = pulls.map(({ number, headRefOid }) => ({
    repo,
    run: number,
    head: headRefOid,
    attempt: 3,
    name: 'Build ' + number,
    headBranch: 'dev',
    status: 'completed',
    conclusion: number === 11 ? 'failure' : 'success',
  }))
  const reads: unknown[] = []
  await page.route('**/api/github', (route) => {
    const query = route.request().postDataJSON()
    reads.push(query)
    return route.fulfill({
      json: query.run
        ? { ...runs[1], jobs: [], total: 0 }
        : { repo, pulls, runs, issues: [], unavailable: [] },
    })
  })
  await page.goto('/')
  await openView(page, 'GitHub')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await page.getByLabel('Pull request view').click()
  await page.getByRole('option', { name: 'Failed runs' }).click()
  await expect(page.locator('.gh-pull-row')).toHaveCount(1)
  expect(reads).toHaveLength(1)
  await page.getByRole('button', { name: /Load jobs · Build 11/ }).click()
  await expect.poll(() => reads.length).toBe(2)
  expect(reads[1]).toEqual({ repo, run: 11, head: pulls[1].headRefOid, attempt: 3 })
  await page.getByLabel('Search workflow runs').fill('#1')
  await expect(page.getByText('Select a run to load its jobs.')).toBeVisible()
  await page.getByRole('tab', { name: 'Pull requests' }).click()
  await expect(page.locator('.gh-pull-row')).toHaveCount(1)
  await page.locator('.gh-queue').getByRole('button', { name: 'Reset' }).click()
  await expect(page.locator('.gh-pull-row')).toHaveCount(2)
  expect(reads).toHaveLength(2)
})
