import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import { join } from 'node:path'

test('a Team blocker needs a confirmed answer to the same live job, persisted in both views', async ({
  page,
}) => {
  const title = 'Test Team publisher blocked refund'
  const answers: { text: string; blockerId?: string }[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/steer')) answers.push(r.postDataJSON())
  })
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill(title)
  await page.getByText('Run with Codex', { exact: true }).click()
  const log = page.locator('.inspector .log')
  await expect(log).toContainText('Waiting for guidance.', { timeout: 15000 })
  const note = log.locator('[data-kind="blocker"]')
  await note.getByRole('button', { name: 'Open team thread' }).click()
  const composer = page.getByLabel('Team message')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await composer.fill('I will confirm with finance.')
  await button('Post').click()
  await expect(composer).toHaveText('')
  expect(answers).toHaveLength(0)
  await expect(page.locator('.team-blocker')).toContainText('clamp the refund')
  await button('Reply to blocker').click()
  await composer.fill('Rejected')
  await button('Answer blocker').click()
  await expect(page.getByText(/Codex rejected/)).toBeVisible()
  await expect(composer).toHaveText('Rejected')
  await page.setViewportSize({ width: 320, height: 780 })
  await composer.fill('Yes. Never refund more than the amount paid.')
  await expect(button('Answer blocker')).toBeEnabled()
  const box = page.locator('.team-composer')
  expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'answer-mobile.png') })
  await page.route(
    '**/api/steer',
    (route) =>
      route.fulfill({
        status: 202,
        json: { status: 'pending', requestId: route.request().postDataJSON().requestId },
      }),
    { times: 1 },
  )
  await button('Answer blocker').click()
  await expect(button('Retry answer')).toBeVisible()
  await composer.fill('New instructions to keep.')
  await button('Retry answer').click()
  const receipt = page.locator('.team-message').filter({ hasText: 'Blocker answered' })
  await expect(receipt).toContainText('Never refund more')
  await expect(receipt.locator('.quoted-note')).toContainText('clamp the refund')
  await expect(page.locator('.team-blocker')).toHaveCount(0)
  await expect(composer).toHaveText('New instructions to keep.')
  expect(answers).toHaveLength(3)
  expect(answers[2]).toEqual(answers[1])
  expect(answers[0].blockerId).toBeTruthy()
  expect(answers[1].blockerId).toBe(answers[0].blockerId)
  await page.setViewportSize({ width: 1280, height: 840 })
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'answered.png') })
  await composer.fill('Complete now')
  await button('Steer session').click()
  await expect(button('Steer session')).toHaveCount(0)
  await page.reload()
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByText(title, { exact: true }).first().click()
  await expect(log).toContainText('Blocker answered by you')
  await expect(note).toContainText('Blocker answered')
  await expect(log).not.toContainText('confirm with finance')
  await note.getByRole('button', { name: 'Open team thread' }).click()
  await expect(receipt).toHaveCount(1)
  await expect(receipt.locator('.quoted-note')).toContainText('clamp the refund')
  expect(answers).toHaveLength(4)
})

test('answer from the question picks the correct Builder when two jobs ask identical questions', async ({
  page,
}) => {
  const sends: { id: string; blockerId: string; text: string }[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/steer')) sends.push(request.postDataJSON())
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const editor = page.getByLabel('Team message', { exact: true })
  await editor.fill('Review refund handling')
  await button('Post').click()
  const jobs: string[] = []
  for (const area of ['Checkout', 'Returns']) {
    await page.locator('.team-message').first().getByTitle('Delegate with thread context').click()
    await page
      .getByLabel('Session title', { exact: true })
      .fill('Test Team publisher blocked refund · ' + area)
    const start = page.waitForResponse('**/api/start')
    await button('Run with Codex').click()
    jobs.push((await (await start).json()).id)
    await expect(page.locator('.inspector .log')).toContainText('Waiting for guidance.', {
      timeout: 16000,
    })
    await button('Source message').click()
    await expect(page.locator('.team-location')).toContainText('Thread · #general')
  }
  const options = page.locator('.team-message').getByRole('button', { name: /Answer .*SF-/ })
  await expect(options).toHaveCount(2)
  const ids = await options.evaluateAll((buttons) =>
    buttons.map((b) =>
      b.closest('article')!.getAttribute('data-chat-receipt')!.replace('team-update-', ''),
    ),
  )
  expect(new Set(ids).size).toBe(2)
  const code = (await options.last().innerText()).match(/SF-\d+/)![0]
  await editor.fill('Cap the amount in Returns.')
  await page.setViewportSize({ width: 320, height: 800 })
  await options.last().click()
  await expect(editor).toBeFocused()
  await expect(editor).toHaveText('Cap the amount in Returns.')
  await expect(page.getByRole('button', { name: /Guidance recipient/ })).toContainText(code)
  expect(sends).toHaveLength(0)
  const work = page.locator('.team-message').filter({ hasText: 'Test Team publisher' }).last()
  await expect(work).toContainText('Needs input')
  await expect(work).not.toContainText('Waiting for Codex')
  expect(
    await work
      .locator('span')
      .evaluateAll((spans) =>
        spans.some((s) => getComputedStyle(s).animationName.includes('sd-fadeIn')),
      ),
  ).toBe(false)
  await expect(options.last()).toHaveAttribute('aria-pressed', 'true')
  await expect(options.first()).toHaveAttribute('aria-pressed', 'false')
  expect(
    await page.locator('.team-conversation').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThan(2)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'two-blockers-320.png') })
  await button('Answer blocker').click()
  await expect(options).toHaveCount(1)
  expect(sends).toMatchObject([
    { id: jobs[1], blockerId: ids[1], text: 'Cap the amount in Returns.' },
  ])
  await options.first().click()
  await editor.fill('Cap the checkout refund too.')
  await button('Answer blocker').click()
  await expect(options).toHaveCount(0)
  expect(sends[1]).toMatchObject({
    id: jobs[0],
    blockerId: ids[0],
    text: 'Cap the checkout refund too.',
  })
  await expect(page.locator('.team-message').filter({ hasText: 'Blocker answered' })).toHaveCount(2)
})
