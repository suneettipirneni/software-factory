import { openView } from './fixtures/openView'
import { expect, type Page } from '@playwright/test'
import { test } from './fixtures/workspace'
import type { BranchComparison } from '../shared/branchReview'
import type { TeamPost } from '../shared/contracts'
const pin = {
  branch: 'refs/heads/dev',
  base: 'refs/heads/main',
  tip: 'b'.repeat(40),
  head: 'a'.repeat(40),
  ancestor: 'c'.repeat(40),
}
const data: BranchComparison = {
  ...pin,
  ahead: 2,
  behind: 1,
  commits: [{ oid: pin.head, subject: 'Simplify checkout' }],
  omitted: 0,
  files: ['lib/cart.ts', 'other.ts'].map((path, index) => ({
    id: String(index),
    path,
    additions: 1,
    deletions: 1,
    binary: false,
  })),
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function setup(page: Page) {
  let stale = false
  const starts: unknown[] = [],
    writes: TeamPost[][] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.postDataJSON())
    if (r.url().endsWith('/api/state') && r.postDataJSON().key === 'team')
      writes.push(r.postDataJSON().value)
  })
  await page.route('**/api/tree', (route) =>
    route.fulfill({
      json: { repository: true, branch: 'dev', head: pin.head.slice(0, 10), files: [], omitted: 0 },
    }),
  )
  await page.route('**/api/branch-review', (route) => {
    const body = route.request().postDataJSON()
    if (body.action === 'refs')
      return route.fulfill({
        json: {
          branch: pin.branch,
          head: pin.head,
          refs: [
            { ref: pin.base, oid: pin.tip },
            { ref: 'refs/heads/stable', oid: pin.tip },
          ],
          omitted: 0,
        },
      })
    if (stale)
      return route.fulfill({
        status: 400,
        json: { error: 'Branch or base changed. Refresh branches and compare again.' },
      })
    if (body.action === 'patch') {
      const file = data.files[Number(body.id)]
      return route.fulfill({
        json: {
          patch: '--- a/' + file.path + '\n+++ b/' + file.path + '\n@@ -1 +1 @@\n-old\n+new\n',
        },
      })
    }
    return route.fulfill({ json: { ...data, base: body.base } })
  })
  await page.goto('/')
  await openView(page, 'Working tree')
  await button(page, 'Compare branch').click()
  await page.getByRole('checkbox', { name: 'Select lib/cart.ts' }).click()
  return {
    starts,
    writes,
    move: () => {
      stale = true
    },
  }
}

test('a moved base blocks sharing and drafting and preserves the rejected note', async ({
  page,
}) => {
  const { starts, writes, move } = await setup(page)
  await button(page, 'Discuss in Team').click()
  const field = page.getByLabel('Message', { exact: true })
  await field.fill('Please check the tax rounding.')
  move()
  await button(page, 'Post to Team').click()
  await expect(page.getByRole('dialog')).toContainText('Branch or base changed')
  await expect(field).toHaveValue('Please check the tax rounding.')
  await button(page, 'Cancel').click()
  await button(page, 'Draft review').click()
  await expect(page.locator('.branch-actions')).toContainText('Branch or base changed')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(starts).toEqual([])
  expect(writes).toEqual([])
})

test('a filtered selection reaches a read-only Reviewer draft and its original Team thread', async ({
  page,
}) => {
  const { starts, writes } = await setup(page)
  await page.getByLabel('Filter branch paths').fill('other')
  await expect(page.locator('.branch-nav')).toContainText('1 hidden')
  await button(page, 'Discuss in Team').click()
  await button(page, 'Post to Team').click()
  await button(page, 'View comparison').click()
  await button(page, 'Draft review').click()
  const text = await page.getByLabel('Instructions', { exact: true }).inputValue()
  for (const expected of ['lib/cart.ts', pin.head, pin.tip, pin.ancestor])
    expect(text).toContain(expected)
  expect(text).not.toContain('other.ts')
  expect(starts).toHaveLength(0)
  await page.getByText('Run with Codex', { exact: true }).click()
  await expect(button(page, 'Source message')).toBeVisible()
  const [root] = writes.at(-1)!
  expect(writes.at(-1)).toHaveLength(1)
  expect(starts).toMatchObject([
    {
      session: { delegation: { kind: 'post', root: root.id, selected: root.id, repo: root.repo } },
    },
  ])
  await button(page, 'Source message').click()
  await expect(page.locator('.team-message[data-jump]')).toBeFocused()
  expect(root.branch?.paths).toEqual(['lib/cart.ts'])
  expect(starts).toMatchObject([{ access: 'read-only' }])
})

test('base picker supports search and resets the old review scope on explicit change', async ({
  page,
}) => {
  await setup(page)
  await button(page, 'Mark reviewed').click()
  await button(page, 'Raw patch').click()
  await expect(page.getByLabel('Raw Git patch')).toContainText('+++ b/lib/cart.ts')
  await button(page, 'Split diff').click()
  await expect(button(page, 'Raw patch')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('diffs-container')).toBeVisible()
  await button(page, 'Base: main').click()
  await page.getByPlaceholder('Find a base branch…').fill('stable')
  await page.getByRole('option', { name: /stable/ }).click()
  await expect(button(page, 'Base: stable')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Select lib/cart.ts' })).not.toBeChecked()
  await expect(button(page, 'Mark reviewed')).toBeEnabled()
  await button(page, 'Next unreviewed file').click()
  await expect(page.locator('.branch-path')).toContainText('other.ts')
})

test('thread replies stay unread while reviewing earlier evidence and clear at the bottom', async ({
  page,
}) => {
  const { starts } = await setup(page)
  await button(page, 'Discuss in Team').click()
  await button(page, 'Post to Team').click()
  const history = Array.from({ length: 40 }, (_, i) => 'Earlier evidence ' + (i + 1)).join('\n\n')
  await page.getByLabel('Team message').fill(history)
  await button(page, 'Post').click()
  await button(page, 'Discuss thread').click()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/start', async (route) => {
    await gate
    await route.continue()
  })
  try {
    await page.getByLabel('Turn limit').click()
    await page.getByRole('option', { name: '2', exact: true }).click()
    await button(page, 'Run 2 read-only turns').click()
    await expect.poll(() => starts.length).toBe(1)
    const log = page.locator('.team-conversation [role=log]')
    await expect(page.getByText('Earlier evidence 40', { exact: true })).toBeInViewport()
    await log.hover()
    await page.mouse.wheel(0, -3000)
    await expect(button(page, 'Latest message')).toBeVisible()
  } finally {
    release()
  }
  const last = page.getByText(/Discussion finished after 2 turns/).first()
  await expect(last).toBeVisible({ timeout: 18000 })
  await expect(last).not.toBeInViewport()
  const unread = page.locator('.team-channels .unread-count')
  await expect(unread).toBeVisible()
  await button(page, 'Latest message').click()
  await expect(last).toBeInViewport()
  await expect(unread).toHaveCount(0)
})
