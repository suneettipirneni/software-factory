import { test, expect, type Page } from '@playwright/test'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const repo = 'org/repo'
const sha = (number: number) => String(number).repeat(40)
const pulls = ['Alpha', 'Beta'].map((title, i) => ({
  title,
  number: i + 1,
  headRefOid: sha(i + 1),
  headRefName: 'feature',
  baseRefName: 'main',
  url: 'https://github.com/org/repo/pull/' + (i + 1),
  body: title + ' description',
  labels: [],
  author: { login: 'dev' },
  additions: 1,
  deletions: 2,
}))
function snapshot(pull: number) {
  const title = pulls[pull - 1].title
  const threads = ['open', 'resolved', 'outdated'].map((state, i) => ({
    id: String(i),
    path: 'src/' + title + i + '.tsx',
    line: i + 1,
    outdated: i === 2,
    resolved: i === 1,
    totalComments: 13,
    comments: ['Review', 'Reply'].map((name, j) => ({
      id: i + '-' + j,
      author: name + 'er',
      body: title + ' ' + state + ' ' + name + ' text',
      url: pulls[pull - 1].url + '#discussion_r' + i,
    })),
  }))
  return { repo, pull, head: sha(pull), total: 90, truncated: true, threads }
}
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
async function prepare(
  page: Page,
  feedback: (pull: number) => Promise<ReturnType<typeof snapshot> | { error: string }>,
) {
  await page.route('**/api/github', async (route) => {
    const { reviews, head } = route.request().postDataJSON()
    if (reviews) expect(head).toBe(sha(reviews))
    const json = reviews
      ? await feedback(reviews)
      : { repo, issues: [], runs: [], pulls, unavailable: [] }
    await route.fulfill({ json, status: 'error' in json ? 403 : 200 })
  })
  await page.goto('/')
  await page.getByTitle('GitHub', { exact: true }).click()
  await button(page, 'Connect').click()
  await button(page, 'Review threads').click()
}
test('review threads stay on the selected PR when an earlier load completes late', async ({
  page,
}) => {
  const pending = deferred()
  await prepare(page, async (pull) => {
    if (pull === 1) await pending.promise
    return snapshot(pull)
  })
  await page.getByRole('button', { name: /Beta #2/ }).click()
  await button(page, 'Review threads').click()
  const review = page.locator('.gh-feedback')
  await expect(review).toContainText('Beta open Review text')
  const received = page.waitForResponse(
    (r) => r.url().endsWith('/api/github') && r.request().postDataJSON().reviews === 1,
  )
  pending.resolve()
  await (await received).finished()
  await expect(review).not.toContainText('Alpha')
  await expect(button(page, 'Draft selected feedback')).toBeDisabled()
  await expect(review).toContainText('Partial results')
  await expect(review).toContainText('3 of 90')
  await review.getByText('Resolved 1', { exact: true }).click()
  await expect(review.locator('.gh-discussion')).toHaveCount(1)
  await review.getByText('Open 2', { exact: true }).click()
  await expect(review.locator('.gh-discussion')).toHaveCount(2)
  await review.getByText('Outdated 1', { exact: true }).click()
  await expect(review.locator('.gh-discussion')).toHaveCount(1)
  await review.getByTitle('src/Beta2.tsx:3').click()
  await expect(review).toContainText('11 earlier replies omitted')
  await review.getByLabel('Select src/Beta2.tsx:3').check()
  await button(page, 'Draft selected feedback (1)').click()
  await expect(page.getByLabel('Session title', { exact: true })).toHaveValue(
    'Address feedback on org/repo #2',
  )
  const input = page.getByLabel('Instructions', { exact: true })
  await expect(input).toHaveValue(/src\/Beta2.tsx:3 · Open · Outdated/)
  await expect(input).toHaveValue(/Beta outdated Reply text/)
  await expect(input).toHaveValue(/@Reviewer/)
  await expect(input).toHaveValue(/Earlier replies omitted/)
  await expect(input).toHaveValue(new RegExp(sha(2)))
  await expect(input).not.toHaveValue(/Alpha|Beta (open|resolved)|1111111111/)
  await input.fill('An editable local prompt')
  await expect(input).toHaveValue('An editable local prompt')
})
test('switching PRs during draft verification discards the old selection and draft', async ({
  page,
}) => {
  const pending = deferred()
  let calls = 0
  await prepare(page, async (pull) => {
    if (++calls === 2) await pending.promise
    return snapshot(pull)
  })
  await page.getByLabel('Select src/Alpha0.tsx:1').check()
  await button(page, 'Draft selected feedback (1)').click()
  await page.getByLabel('Search GitHub').fill('Beta')
  await button(page, 'Review threads').click()
  await expect(page.locator('.gh-feedback')).toContainText('Beta open Review text')
  const received = page.waitForResponse(
    (r) => r.url().endsWith('/api/github') && r.request().postDataJSON().reviews === 1,
  )
  pending.resolve()
  await (await received).finished()
  await expect(button(page, 'Draft selected feedback')).toBeDisabled()
  await expect(page.getByLabel('Session title', { exact: true })).toHaveCount(0)
  await expect(page.locator('.gh-feedback')).not.toContainText('Alpha')
  await page.getByLabel('Select src/Beta1.tsx:2').check()
  await button(page, 'Draft selected feedback (1)').click()
  await expect(page.getByLabel('Session title', { exact: true })).toHaveValue(
    'Address feedback on org/repo #2',
  )
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(
    /Beta resolved Review text/,
  )
  await expect(page.getByLabel('Instructions', { exact: true })).not.toHaveValue(
    /Alpha|Beta open|1111111111/,
  )
})
test('unavailable review data can be retried and is distinct from an empty PR', async ({
  page,
}) => {
  let calls = 0
  await prepare(page, async (pull) =>
    ++calls === 1
      ? { error: 'Check repository access' }
      : { ...snapshot(pull), total: 0, truncated: false, threads: [] },
  )
  const review = page.locator('.gh-feedback')
  await expect(review).toContainText('Check repository access')
  await button(page, 'Retry').click()
  await expect(review).toContainText('No review threads')
  await expect(review).not.toContainText('Check repository access')
  await expect(button(page, 'Draft selected feedback')).toBeDisabled()
})
test('review draft rechecks the head and refuses changed feedback', async ({ page }) => {
  let calls = 0
  await prepare(page, async (pull) => {
    const result = snapshot(pull)
    if (++calls === 2) result.head = sha(2)
    if (calls === 4) result.threads[0].resolved = true
    return result
  })
  for (const message of ['pull request changed', 'Review feedback changed']) {
    await page.getByLabel('Select src/Alpha0.tsx:1').check()
    await button(page, 'Draft selected feedback (1)').click()
    await expect(page.locator('.gh-feedback')).toContainText(message)
    await expect(page.getByLabel('Session title', { exact: true })).toHaveCount(0)
    if (calls === 2) await button(page, 'Retry').click()
  }
})

test('repository, patch and check failures recover independently', async ({ page }) => {
  const attempts = { repo: 0, patch: 0, checks: 0 }
  await page.route('**/api/github', (route) => {
    const { pull, checks } = route.request().postDataJSON()
    const kind = checks ? 'checks' : pull ? 'patch' : 'repo'
    if (++attempts[kind] === 1)
      return route.fulfill({ status: 503, json: { error: kind + ' unavailable' } })
    const json = checks
      ? [{ name: 'typecheck', result: 'passed', state: 'SUCCESS' }]
      : pull
        ? { patch: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b' }
        : { repo, pulls, runs: [], issues: [], unavailable: [] }
    return route.fulfill({ json })
  })
  await page.goto('/')
  await page.getByTitle('GitHub', { exact: true }).click()
  for (const [action, retry, kind] of [
    ['Connect', 'Connect', 'repo'],
    ['Load checks', 'Retry checks', 'checks'],
    ['View patch', 'View patch', 'patch'],
  ]) {
    await button(page, action).click()
    await expect(page.locator('.github')).toContainText(kind + ' unavailable')
    await button(page, retry).click()
    await expect(page.locator('.github')).not.toContainText(kind + ' unavailable')
  }
  await expect(page.locator('.gh-diff')).toBeVisible()
  await expect(page.locator('.ci-checks')).toContainText('typecheck')
  await page.getByRole('button', { name: /Beta #2/ }).click()
  await expect(page.locator('.ci-checks, .gh-diff')).toHaveCount(0)
  expect(attempts).toEqual({ repo: 2, patch: 2, checks: 2 })
})

test('CI handoff rechecks the selected revision and only drafts reviewed failures', async ({
  page,
}) => {
  const heads: string[] = []
  const second = deferred()
  await page.route('**/api/github', (route) => {
    const { checks, head } = route.request().postDataJSON()
    if (!checks)
      return route.fulfill({ json: { repo, pulls, issues: [], runs: [], unavailable: [] } })
    heads.push(head)
    const name =
      heads.length === 1
        ? 'outdated-test'
        : 'current-test / packages/checkout/verify-card-discount-boundaries'
    const respond = () => route.fulfill({ json: [{ name, state: 'FAILURE', result: 'failed' }] })
    return heads.length === 2 ? second.promise.then(respond) : respond()
  })
  await page.goto('/')
  await page.getByTitle('GitHub', { exact: true }).click()
  await button(page, 'Connect').click()
  await button(page, 'Load checks').click()
  await expect(page.locator('.ci-checks')).toContainText('outdated-test')
  await page.setViewportSize({ width: 320, height: 800 })
  await button(page, 'Investigate failures').click()
  try {
    await expect(button(page, 'Verifying checks…')).toBeDisabled()
    await expect(button(page, 'Investigate failures')).toBeDisabled()
    await expect(page.locator('.ci-checks')).toContainText('outdated-test')
  } finally {
    second.resolve()
  }
  await expect(page.getByText(/Failed checks changed/)).toBeVisible()
  const prompt = page.getByLabel('Instructions', { exact: true })
  await expect(prompt).toHaveCount(0)
  await expect(page.locator('.ci-checks')).toContainText('current-test')
  const panel = page.locator('.ci-checks')
  await panel.scrollIntoViewIfNeeded()
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/checks-changed-320.png' })
  await button(page, 'Investigate failures').click()
  await expect(prompt).toHaveValue(/current-test/)
  await expect(prompt).not.toHaveValue(/outdated-test/)
  await expect(prompt).toHaveValue(new RegExp(sha(1)))
  expect(heads).toEqual([sha(1), sha(1), sha(1)])
})
