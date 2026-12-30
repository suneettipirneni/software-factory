import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'

test('recent answers opens the chosen exchange, preserves drafts and launches only on send', async ({
  page,
}) => {
  const prompts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) prompts.push(r.postDataJSON().prompt)
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  const recent = page.getByRole('button', { name: 'Recent answers', exact: true })
  const answers = page.locator('[data-chat-receipt^="discussion-"]')
  const search = page.getByRole('combobox', { name: 'Recent answers' })
  await expect(recent).toHaveCount(0)
  for (const [i, question] of [
    'How do we clamp invoice discounts?',
    'Where is the retry timeout?',
  ].entries()) {
    await field.fill(question)
    await field.press('Enter')
    await expect(answers).toHaveCount(i + 1, { timeout: 15000 })
  }
  await field.focus()
  await field.press('Alt+ArrowUp')
  await expect(search).toBeFocused()
  await expect(page.getByRole('option')).toHaveCount(2)
  await expect(page.getByRole('option').first()).toContainText('retry timeout')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/recent-answers.png' })
  await search.fill('invoice')
  await expect(page.getByRole('option')).toHaveCount(1)
  await search.press('Enter')
  await expect(field).toBeFocused()
  await expect(page.getByLabel('Clear reply target')).toBeVisible()
  await field.fill('Which test covers that?')
  await field.press('Escape')
  await expect(recent).toBeFocused()
  await field.fill('Keep this channel draft')
  await field.press('Alt+ArrowUp')
  await expect(search).toHaveCount(0)
  await recent.click()
  await search.fill('invoice')
  await search.press('Enter')
  await expect(field).toHaveText('Which test covers that?')
  expect(prompts).toHaveLength(2)
  await field.press('Enter')
  await expect(answers).toHaveCount(2, { timeout: 15000 })
  expect(prompts).toHaveLength(3)
  expect(prompts[2]).toContain('invoice discounts')
  expect(prompts[2]).toContain('"replyTarget":true')
  expect(prompts[2]).not.toMatch(/retry timeout|Keep this channel draft/)
  await page.getByTitle('Back to channel').click()
  await expect(field).toHaveText('Keep this channel draft')
  await page.getByTitle('Message Builder', { exact: true }).click()
  await expect(recent).toHaveCount(0)
})

test('recent answers distinguish speakers in a relay and fit a narrow pane', async ({ page }) => {
  const prompts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) prompts.push(r.postDataJSON().prompt)
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('@Builder @Reviewer What happens on cancellation?')
  await page.getByRole('button', { name: 'Ask both' }).click()
  await expect(page.locator('[data-chat-receipt^="discussion-"]')).toHaveCount(2, {
    timeout: 20000,
  })
  await page.setViewportSize({ width: 320, height: 800 })
  const trigger = page.getByRole('button', { name: 'Recent answers', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'Recent answers' })
  await expect(dialog.getByRole('option')).toHaveCount(2)
  await expect(dialog.getByRole('option').first()).toContainText('Reviewer')
  await expect(dialog.getByRole('option').last()).toContainText('Builder')
  await expect(dialog.getByRole('option').last()).toContainText('cancellation')
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await dialog.getByRole('option').last().click()
  await expect(field).toBeFocused()
  await field.fill('How should I reproduce that?')
  await expect(page.getByRole('button', { name: 'Send to Builder' })).toBeVisible()
  expect(prompts).toHaveLength(2)
})
