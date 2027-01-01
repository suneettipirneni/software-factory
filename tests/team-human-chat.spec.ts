import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test.use({ legacyAgents: true })
test('an ordinary joke gets one quiet reaction during a later requested turn', async ({ page }) => {
  let calls = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) calls++
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('Ha! green at last')
  await page.getByRole('button', { name: /^Post( only)?$/ }).click()
  const post = page.locator('.team-message').filter({ hasText: 'Ha! green at last' })
  await expect(post).toHaveCount(1)
  expect(calls).toBe(0)
  await field.fill('@Reviewer Check existing request fixture?')
  await field.press('Enter')
  const emoji = post.getByRole('img', { name: 'Reviewer reacted 🎉' })
  await expect(emoji).toHaveCount(1, { timeout: 15000 })
  await expect(
    page.getByText('The requested check is complete.', { exact: true }).first(),
  ).toBeVisible()
  await page.evaluate('window.__factoryFlushWrites()')
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(emoji).toHaveCount(1)
  expect(calls).toBe(1)
  await expect(page.locator('.team-channels .unread-count')).toHaveCount(0)
})

test('ordinary Enter saves before dispatch and renders the aside and answer flat after reload', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  let release!: () => void
  const saved = new Promise<void>((resolve) => {
    release = resolve
  })
  let calls = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) calls++
  })
  await page.route('**/api/state', async (route) => {
    if (route.request().postDataJSON().key === 'team') await saved
    await route.continue()
  })
  await field.fill('The mobile tests are green at last! Six days chasing that one 🥳')
  await field.press('Enter')
  try {
    await expect(page.locator('.team-message').filter({ hasText: 'Six days' })).toHaveCount(1)
    expect(calls).toBe(0)
  } finally {
    release()
  }
  for (const reload of [false, true]) {
    if (reload) {
      await page.evaluate('window.__factoryFlushWrites()')
      await page.reload()
      await page.getByTitle('Team', { exact: true }).click()
    }
    const rows = page.locator('.team-message')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(1)).toContainText('Worth the wait!')
    await expect(rows.nth(2)).toContainText('The requested check is complete.')
    await expect(rows.nth(1).getByTitle('Reply to thread')).toHaveCount(0)
    await expect(rows.nth(2)).not.toHaveClass(/\breply\b/)
    await expect(rows.locator('.quoted-note,.reply-rail')).toHaveCount(0)
    await expect(rows.first()).not.toContainText('2 replies')
    await expect(page.locator('.team-channels .unread-count')).toHaveCount(0)
    expect(calls).toBe(1)
  }
})

test('an identical final emoji stays in the journal but appears once on the human message', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('Tacos it is 🌮 Just a reaction on this one is plenty.')
  await field.press('Enter')
  for (const reload of [false, true]) {
    if (reload) {
      await page.evaluate('window.__factoryFlushWrites()')
      await page.reload()
      await page.getByTitle('Team', { exact: true }).click()
    }
    await expect(page.getByRole('img', { name: 'Lead reacted 🌮' })).toHaveCount(1)
    await expect(page.locator('[data-live-reply]')).toHaveCount(0)
    await expect(page.locator('.team-message')).toHaveCount(1)
    await expect(page.locator('.team-channels .unread-count')).toHaveCount(0)
  }
})

test('quiet acknowledgment clears the pending request and runs a queued human post once', async ({
  page,
}) => {
  let unblock!: () => void
  const hold = new Promise<void>((resolve) => {
    unblock = resolve
  })
  let calls = 0
  await page.route('**/api/start', async (route) => {
    if (++calls === 1) await hold
    await route.continue()
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('Tacos it is 🌮 Just a reaction on this one is plenty. Quiet fixture')
  await field.press('Enter')
  try {
    await expect.poll(() => calls).toBe(1)
    await field.fill('@Reviewer What else?')
    await field.press('Enter')
    await expect(page.getByText(/Reply queued/).first()).toBeVisible()
  } finally {
    unblock()
  }
  await expect.poll(() => calls).toBe(2)
  await expect(page.getByRole('img', { name: 'Lead reacted 🌮' })).toHaveCount(1)
  await expect(page.locator('[data-live-reply]')).toHaveCount(0)
  await page.evaluate('window.__factoryFlushWrites()')
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(page.getByRole('img', { name: 'Lead reacted 🌮' })).toHaveCount(1)
  await expect(
    page.getByText(/Reply paused|Resume reply|without a response|Discussion stopped/),
  ).toHaveCount(0)
  await field.fill('@Reviewer Who hearted that fixture?')
  await field.press('Enter')
  await expect(page.getByText('Lead reacted with a taco.', { exact: true }).first()).toBeVisible()
  expect(calls).toBe(3)
})
