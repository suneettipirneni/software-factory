import { test, expect, type Page } from '@playwright/test'
import type { TeamDraft } from '../shared/contracts'

// Synchronize with the actual checkout write, not the optimistic React render.
function saved(page: Page, accept: (rows: TeamDraft[]) => boolean) {
  return page.waitForResponse((response) => {
    if (
      !response.ok() ||
      !response.url().endsWith('/api/state') ||
      response.request().method() !== 'POST'
    )
      return false
    const payload = response.request().postDataJSON()
    return payload.key === 'teamDrafts' && accept(payload.value)
  })
}

test('channel and reply drafts survive reload, reopen separately and clear only on discard or post', async ({
  page,
}) => {
  const channel = 'draft-' + crypto.randomUUID().slice(0, 8)
  const topic = 'Planning ' + channel
  const reply = 'Check the follow-up ' + channel
  const note = 'Unsent note ' + channel
  const composer = page.getByLabel('Team message')
  const post = page.getByRole('button', { name: 'Post', exact: true })
  const drafts = page.getByRole('button', { name: /^Drafts \d+$/ })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page.getByTitle('New channel').click()
  await page.getByLabel('Channel name').fill(channel)
  await page.getByRole('button', { name: 'Create channel' }).click()
  await composer.fill(topic)
  await post.click()
  await expect(composer).toHaveValue('')
  await composer.fill(note)
  await page
    .locator('.team-message')
    .filter({ hasText: topic })
    .getByText('Reply', { exact: true })
    .click()
  await expect(composer).toHaveValue('')
  const both = saved(page, (rows) => rows.filter((d) => d.channel === channel).length === 2)
  await composer.fill(reply)
  await both
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await drafts.click()
  const list = page.getByRole('dialog')
  const entry = (text: string) => list.getByRole('article').filter({ hasText: text })
  await expect(entry(note)).toBeVisible()
  await entry(reply).getByRole('button', { name: 'Open draft' }).click()
  await expect(page.locator('.team-location')).toContainText('Thread')
  await expect(composer).toHaveValue(reply)
  await expect(page.locator('.team-message')).toHaveCount(1)
  const sent = saved(
    page,
    (rows) => rows.some((d) => d.body === note) && !rows.some((d) => d.body === reply),
  )
  await post.click()
  await sent
  await expect(page.locator('.team-message').filter({ hasText: reply })).toHaveCount(1)
  await drafts.click()
  await entry(note).getByTitle('Discard draft').click()
  await list.getByRole('button', { name: 'Keep editing' }).click()
  await entry(note).getByRole('button', { name: 'Open draft' }).click()
  await expect(composer).toHaveValue(note)
  await drafts.click()
  await entry(note).getByTitle('Discard draft').click()
  const removed = saved(page, (rows) => !rows.some((d) => d.channel === channel))
  await list.getByRole('button', { name: 'Discard draft', exact: true }).click()
  await removed
  await expect(entry(note)).toHaveCount(0)
  await expect(page.locator('.team-message').filter({ hasText: note })).toHaveCount(0)
})
