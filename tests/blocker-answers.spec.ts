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
