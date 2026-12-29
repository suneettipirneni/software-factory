import { test, expect } from '@playwright/test'
test('content search opens and pins the selected line without copying source into the brief', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Codebase', { exact: true }).click()
  await page.getByRole('button', { name: 'Search code', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Search text').fill('"software-factory"')
  await dialog.getByLabel('Path contains').fill('package.json')
  await dialog.getByRole('button', { name: 'Search', exact: true }).click()
  const hit = dialog.getByRole('button', { name: /Open package\.json line \d+/ }).first()
  await expect(hit).toBeVisible()
  const line = (await hit.getAttribute('aria-label'))!.split(' ').at(-1)
  await hit.click()
  await page.getByRole('button', { name: 'Add L' + line, exact: true }).click()
  await expect(page.getByTitle('Open package.json#L' + line, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Prepare session' }).click()
  const brief = page.getByLabel('Instructions', { exact: true })
  await expect(brief).toHaveValue(new RegExp('package.json#L' + line))
  await expect(brief).not.toHaveValue(/"name": "software-factory"/)
})

test('compact code search separates skipped files from empty scans and keeps keyboard results visible', async ({
  page,
}) => {
  const path = 'packages/' + 'very-long-folder/'.repeat(15) + 'example.ts'
  const file = { path, id: 'example' }
  let failed = false
  await page.route('**/api/source', (route) => {
    const { search, id } = route.request().postDataJSON()
    if (id) return route.fulfill({ json: { name: path, contents: 'factory\n'.repeat(32) } })
    if (!search)
      return route.fulfill({
        json: { files: [file], commands: [], limited: false, tracked: true },
      })
    if (!failed) {
      failed = true
      return route.fulfill({ status: 503, json: { error: 'Search unavailable' } })
    }
    if (search.matchCase)
      return route.fulfill({ json: { scanned: 1, candidates: 1, groups: [], reasons: [] } })
    const hits = Array.from({ length: 12 }, (_, i) => ({
      line: i + 10,
      before: 'a'.repeat(56),
      match: 'factory',
      after: 'b'.repeat(80),
    }))
    return route.fulfill({
      json: {
        scanned: 1,
        candidates: 2,
        reasons: ['Reached the 16 MiB scan limit.'],
        groups: [{ ...file, revision: 'test', hits }],
      },
    })
  })
  await page.goto('/')
  await page.getByTitle('Codebase', { exact: true }).click()
  const trigger = page.getByRole('button', { name: 'Search code', exact: true })
  await expect(trigger).toBeVisible()
  await page.setViewportSize({ width: 320, height: 660 })
  await page.keyboard.press('Control+Shift+f')
  const dialog = page.getByRole('dialog')
  const text = dialog.getByLabel('Search text')
  await expect(text).toBeFocused()
  await text.fill('Factory')
  await dialog.getByLabel('Match case').click()
  await text.press('Enter')
  await expect(dialog.getByRole('alert')).toContainText('Search unavailable')
  await dialog.getByRole('button', { name: 'Retry' }).click()
  await expect(dialog.getByRole('status')).toContainText('No matching lines')
  await dialog.getByLabel('Match case').click()
  await text.press('Enter')
  await expect(dialog.getByRole('status')).toContainText('Partial results')
  await expect(dialog.getByTitle(path)).toBeVisible()
  const hits = dialog.getByRole('button', { name: /^Open packages/ })
  await expect(hits).toHaveCount(12)
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  const count = dialog.locator('h3 small')
  expect(await count.evaluate((n) => n.clientHeight)).toBeLessThan(24)
  await text.press('ArrowDown')
  await expect(hits.first()).toBeFocused()
  await page.keyboard.press('End')
  await expect(hits.last()).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(hits.nth(10)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'Add L20' }).click()
  await page.locator('.source-tabs').getByRole('button', { name: /Brief/ }).click()
  await expect(page.getByTitle('Open ' + path + '#L20', { exact: true })).toBeVisible()
})

test('selected source lines travel through Team as an editable draft and reopen after reload', async ({
  page,
}) => {
  let launches = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) launches++
  })
  const team = () => page.getByTitle('Team', { exact: true }).click()
  const engineering = () =>
    page.locator('.team-channels button').filter({ hasText: 'engineering' }).first().click()
  await page.goto('/')
  await team()
  await engineering()
  await page.getByLabel('Team message').fill('Release triage')
  await page.getByTitle('Codebase', { exact: true }).click()
  await page.getByLabel('Objective').fill('Which dependencies determine the build?')
  await page.keyboard.press('Control+p')
  const picker = page.getByRole('dialog').getByRole('combobox')
  await picker.fill('package.json:10-12')
  await picker.press('Enter')
  await page.getByRole('button', { name: 'Add L10-L12', exact: true }).click()
  await page.getByText('Discuss in Team', { exact: true }).click()
  const composer = page.getByLabel('Team message')
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Source locations added' })
  await expect(toast).toBeVisible()
  await expect
    .poll(async () => {
      const message = await page.locator('.team-composer').boundingBox()
      const notification = await toast.boundingBox()
      return !!(message && notification && notification.y + notification.height <= message.y)
    })
    .toBe(true)
  await expect(composer).toHaveText(
    /Release triage[\s\S]*Which dependencies[\s\S]*package.json#L10-L12/,
  )
  await expect(composer).not.toHaveText(/playwright test/)
  await expect(composer.locator('[data-item=source]')).toContainText('package.json#L10-L12')
  await expect(page.locator('.team-message').filter({ hasText: 'Which dependencies' })).toHaveCount(
    0,
  )
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/state') && r.request().postDataJSON().key === 'team' && r.ok(),
  )
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await saved
  await page.reload()
  await team()
  await engineering()
  await page.getByTitle('Open package.json#L10-L12 in Codebase').last().click()
  await expect(page.locator('.source-grid article header code')).toHaveText('package.json#L10-L12')
  expect(launches).toBe(0)
})
