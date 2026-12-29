import { expect, test } from '@playwright/test'

test('Git previews are opt-in, isolated across checkouts and recover from a failed refresh', async ({
  page,
}) => {
  const choices = ['main', 'topic'].map((branch, index) => ({
    id: index ? 'b'.repeat(24) : 'root',
    path: '/fixtures/' + branch,
    name: 'ledger',
    branch,
    head: 'a'.repeat(40),
    main: !index,
    root: !index,
  }))
  await page.route('**/api/projects', (route) =>
    route.fulfill({ json: { selected: 'root', choices } }),
  )
  const calls: string[] = []
  let release!: () => void
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/checkout-status', async (route) => {
    const input = route.request().postDataJSON()
    expect(Object.keys(input).sort()).toEqual(['branch', 'head', 'id'])
    calls.push(input.branch)
    const attempt = calls.length
    if (attempt === 1) await waiting
    if (attempt === 3)
      return route.fulfill({ status: 400, json: { error: 'Checkout changed. Refresh checkouts.' } })
    return route.fulfill({
      json: {
        ...input,
        locked: input.branch === 'topic',
        staged: 1,
        unstaged: 2,
        untracked: 3,
        conflicts: input.branch === 'topic' ? 1 : 0,
        tracking: { phase: 'tracked', upstream: 'origin/' + input.branch, ahead: 4, behind: 5 },
      },
    })
  })
  await page.goto('/')
  await page.getByTitle('Projects & worktrees', { exact: true }).click()
  const preview = (branch: string) =>
    page.getByRole('button', { name: 'Preview Git status for ledger on ' + branch })
  await expect(preview('main')).toBeVisible()
  expect(calls).toHaveLength(0)
  const url = page.url()
  await preview('main').click()
  await expect(page.getByText('Checking Git status…')).toBeVisible()
  await expect.poll(() => calls.length).toBe(1)
  await preview('topic').click()
  const status = page.getByRole('region', { name: 'Git status' })
  await expect(status).toContainText('Merge conflicts')
  await expect(status).toContainText('Locked')
  await expect(status.locator('dd')).toHaveText(['1', '2', '3', '1'])
  const stale = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/checkout-status') &&
      response.request().postDataJSON().branch === 'main',
  )
  release()
  await stale
  await expect(status).toContainText('origin/topic · 4 ahead · 5 behind')
  await page.setViewportSize({ width: 320, height: 780 })
  await expect(status).toBeVisible()
  expect(await status.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  const refresh = page.getByRole('button', { name: 'Refresh Git status' })
  await refresh.click()
  await expect(page.getByText('Checkout changed. Refresh checkouts.')).toBeVisible()
  await refresh.click()
  await expect(status).toContainText('origin/topic')
  await page.getByTitle('Refresh checkouts', { exact: true }).click()
  await expect(status).toHaveCount(0)
  await expect(preview('topic')).toHaveAttribute('aria-expanded', 'false')
  expect(calls).toEqual(['main', 'topic', 'topic', 'topic'])
  expect(page.url()).toBe(url)
})
