import { expect, type Page } from '@playwright/test'
import { test } from './fixtures/workspace'
import AxeBuilder from '@axe-core/playwright'
import { join } from 'node:path'
import type { TeamPost } from '../shared/contracts'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const title = 'Inspect the cache handoff'
const selected = 'Check the affected cache key in the parser.'
const extra = 'Reproduce after a warm restart.'
const other = 'Private follow-up for another release.'
async function save(page: Page, url: string, posts: TeamPost[]) {
  const r = await page.request.post(url + '/api/state', {
    headers: { Origin: url, 'X-Factory': '1' },
    data: { key: 'team', value: posts },
  })
  expect(r.ok(), await r.text()).toBeTruthy()
}
async function launchForm(page: Page, url: string) {
  const { project } = await (
    await page.request.post(url + '/api/info', {
      headers: { Origin: url, 'X-Factory': '1' },
      data: {},
    })
  ).json()
  const root = {
    repo: project,
    id: 'cache',
    created: Date.now() - 180000,
    author: 'You',
    channel: 'general',
    body: extra,
  }
  const reply = {
    ...root,
    id: 'review',
    parent: 'cache',
    author: 'Reviewer',
    created: Date.now() - 120000,
    body: selected,
  }
  const posts = [
    root,
    reply,
    { ...reply, id: 'private', created: Date.now() - 60000, author: 'Lead', body: other },
  ]
  await save(page, url, posts)
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page
    .locator('.team-message')
    .filter({ hasText: selected })
    .getByTitle('Delegate with thread context')
    .click()
  await page.getByLabel('Session title', { exact: true }).fill(title)
  const card = page.getByRole('group', { name: 'Team delegation' })
  await expect(card).toContainText('Reviewer')
  await expect(card).toContainText('#general')
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(new RegExp(selected))
  await expect(page.getByLabel('Instructions', { exact: true })).not.toHaveValue(new RegExp(extra))
  await card.getByRole('button', { name: /Thread context/ }).click()
  await card.getByRole('checkbox', { name: /warm restart/ }).check()
  await expect(card).toContainText('1 of 2 added')
  return posts
}
async function check(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary])).toEqual([])
  for (const el of await page.locator('.delegation, [role=dialog],.delegation-list').all())
    expect(await el.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
}
test('lost launch response keeps the delegated reply, exact context and source navigation', async ({
  page,
  context,
  baseURL,
}) => {
  await launchForm(page, baseURL!)
  await check(page, '01-context')
  await page.setViewportSize({ width: 320, height: 795 })
  await check(page, '02-context-320')
  await page.setViewportSize({ width: 1280, height: 835 })
  let accepted!: () => void
  const ready = new Promise<void>((resolve) => (accepted = resolve))
  const payloads: { prompt: string }[] = []
  context.on('request', (r) => {
    if (r.url().endsWith('/api/start')) payloads.push(r.postDataJSON())
  })
  await page.route('**/api/start', async (route) => {
    const result = await route.fetch()
    expect(result.ok(), await result.text()).toBeTruthy()
    accepted()
  })
  await button(page, 'Run with Codex').click()
  await ready
  await page.close()
  expect(payloads[0].prompt).toContain(selected)
  expect(payloads[0].prompt).toContain(extra)
  expect(payloads[0].prompt).not.toContain(other)
  const next = await context.newPage()
  const state = next.waitForResponse(
    (r) => r.url().endsWith('/api/state') && !r.request().postDataJSON().key,
  )
  await next.goto('/')
  const snapshot = await (await state).json()
  expect(snapshot.team).toHaveLength(3)
  expect(snapshot.tasks).toHaveLength(1)
  await next.getByTitle('Sessions', { exact: true }).click()
  await next.getByText(title, { exact: true }).first().click()
  await expect(next.locator('.log')).toContainText('Factory ready', { timeout: 16000 })
  const card = next.getByRole('group', { name: 'Team delegation' })
  await expect(card).toContainText('Reviewer')
  await card.getByRole('button', { name: /From Reviewer/ }).click()
  await expect(card.getByRole('blockquote')).toContainText(selected)
  await check(next, '03-recovered')
  await button(next, 'Source message').click()
  await expect(next.locator('.team-location')).toContainText('Thread · #general')
  await expect(next.locator('.team-message[data-jump]')).toContainText(selected)
  await expect(next.locator('.team-message[data-jump]')).toBeFocused()
  await expect(next.locator('.team-message').filter({ hasText: title })).toHaveCount(1)
  await check(next, '04-source')
  expect(payloads).toHaveLength(1)
})
test('queue to launch and follow-up preserve the source, a changed source becomes historical', async ({
  page,
  baseURL,
}) => {
  const posts = await launchForm(page, baseURL!)
  await button(page, 'Add to queue').click()
  await expect(button(page, 'Review and launch')).toBeVisible()
  await page.evaluate(() =>
    (window as unknown as { __factoryFlushWrites: () => Promise<void> }).__factoryFlushWrites(),
  )
  await page.reload()
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByText(title, { exact: true }).first().click()
  await button(page, 'Review and launch').click()
  const input = page.getByLabel('Instructions', { exact: true })
  await expect(input).toHaveValue(new RegExp(extra))
  await expect(input).not.toHaveValue(new RegExp(other))
  await input.fill('Inspect just the cache configuration.')
  const replaced = posts.map((p) =>
    p.id === 'review' ? { ...p, body: 'Different assignment' } : p,
  )
  await save(page, baseURL!, replaced)
  const launch = button(page, 'Run with Codex')
  await launch.click()
  await expect(page.getByRole('alert')).toContainText('Team message changed')
  await expect(input).toHaveValue('Inspect just the cache configuration.')
  await check(page, '05-stale')
  await save(page, baseURL!, posts)
  await launch.click()
  await expect(page.locator('.inspector .status')).toHaveText('In review', { timeout: 14000 })
  await page.getByLabel('Message', { exact: true }).fill('Check again.')
  await page.getByLabel('Send to Codex').click()
  await expect(page.locator('.log')).toContainText('Factory resumed', { timeout: 14000 })
  await expect(button(page, 'Source message')).toBeVisible()
  await save(page, baseURL!, replaced)
  await page.reload()
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByText(title, { exact: true }).first().click()
  await expect(page.locator('.delegation')).toContainText('Original message unavailable')
  await expect(button(page, 'Source message')).toHaveCount(0)
  await page.setViewportSize({ width: 320, height: 795 })
  await page.getByRole('button', { name: /From Reviewer/ }).click()
  await check(page, '06-history-320')
})

test('two Builders in one thread receive independently addressed guidance with safe retry', async ({
  page,
}) => {
  const sends: { id: string; requestId: string; text: string }[] = []
  const jobs: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/steer')) sends.push(r.postDataJSON())
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const composer = page.getByLabel('Team message', { exact: true })
  await composer.fill('Investigate cache invalidation')
  await button(page, 'Post').click()
  for (const task of ['Reproduce', 'Inspect tests']) {
    await page.locator('.team-message').first().getByTitle('Delegate with thread context').click()
    await page.getByLabel('Session title', { exact: true }).fill('Test live steer · ' + task)
    const start = page.waitForResponse('**/api/start')
    await button(page, 'Run with Codex').click()
    jobs.push((await (await start).json()).id)
    await expect(page.locator('.inspector .log')).toContainText(
      'Checking the existing implementation.',
      { timeout: 16000 },
    )
    await button(page, 'Source message').click()
    await expect(page.locator('.team-location')).toContainText('Thread · #general')
  }
  const selector = page.getByRole('button', { name: /^Guidance recipient/ })
  const steer = button(page, 'Steer session')
  await expect(page.locator('.team-direction')).toHaveCount(1)
  await expect(composer).toHaveCount(1)
  await expect(selector).toBeVisible()
  await composer.fill('I will update the issue.')
  await button(page, 'Post').click()
  await expect(composer).toHaveValue('')
  expect(sends).toHaveLength(0)
  await composer.fill('Check the cache key format.')
  await selector.click()
  const choice = page.getByRole('menuitemradio', { name: /Inspect tests/ })
  const code = (await choice.innerText()).match(/SF-\d+/)![0]
  async function verifyMenu() {
    const ids = page.getByRole('menuitemradio').locator('[data-session-code]')
    await expect(ids).toHaveCount(2)
    for (const el of await page
      .getByRole('menuitemradio')
      .locator('[data-session-code], bdi')
      .all()) {
      expect(
        await el.evaluate((node) => {
          const box = node.getBoundingClientRect()
          const menu = node.closest('[role=menu]')!.getBoundingClientRect()
          return (
            box.width > 0 &&
            box.left >= Math.max(0, menu.left) &&
            box.right <= Math.min(innerWidth, menu.right) &&
            node.scrollWidth <= node.clientWidth + 1 &&
            node.scrollHeight <= node.clientHeight + 1
          )
        }),
      ).toBe(true)
    }
  }
  await verifyMenu()
  await check(page, '07-recipient')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 320, height: 815 })
  await selector.click()
  await verifyMenu()
  await check(page, '07b-recipient-320')
  await choice.click()
  await expect(selector).toContainText(code)
  await page.route(
    '**/api/steer',
    (r) =>
      r.fulfill({
        status: 202,
        json: { status: 'pending', requestId: r.request().postDataJSON().requestId },
      }),
    { times: 1 },
  )
  await steer.click()
  await expect(selector).toBeDisabled()
  await expect(button(page, 'Retry guidance')).toBeVisible()
  await page.getByRole('button', { name: /Original guidance/ }).click()
  await expect(page.locator('.team-direction blockquote')).toHaveText('Check the cache key format.')
  await check(page, '08-uncertain-320')
  await composer.fill('Complete now')
  await button(page, 'Retry guidance').click()
  const receipt = page.locator('.team-message').filter({ hasText: 'Check the cache key format.' })
  await expect(receipt).toHaveCount(1)
  await expect(receipt).toContainText('Guidance sent → ' + code)
  await expect(composer).toHaveValue('Complete now')
  expect(sends[0].id).toBe(jobs[1])
  expect(sends[1]).toEqual(sends[0])
  await steer.click()
  await expect(page.locator('.team-direction')).toContainText('Previous session unavailable')
  await expect(steer).toHaveCount(0)
  await expect(composer).toHaveValue('')
  await page.setViewportSize({ width: 1280, height: 835 })
  await check(page, '09-reselect')
  await selector.click()
  await page.getByRole('menuitemradio', { name: /Reproduce/ }).click()
  await composer.fill('Complete now')
  await steer.click()
  await expect(page.locator('.team-direction')).toHaveCount(0)
  expect(sends.map((s) => s.id)).toEqual([jobs[1], jobs[1], jobs[1], jobs[0]])
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(receipt).toHaveCount(1)
  await expect(
    page.locator('.team-message').filter({ hasText: 'Finished after steering.' }),
  ).toHaveCount(2)
})
