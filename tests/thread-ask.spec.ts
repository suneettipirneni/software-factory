import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'

test('a question stays in the open thread, uses only approved excerpts and relays the first answer', async ({
  page,
}) => {
  const requests: Array<{
    prompt: string
    access: string
    session: { handoff: { discussion: string } }
  }> = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) requests.push(r.postDataJSON())
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  const post = async (text: string) => {
    await field.fill(text)
    await page.getByRole('button', { name: 'Post', exact: true }).click()
    await expect(field).toHaveText('')
    await expect(page.getByText(text, { exact: true })).toBeVisible()
  }
  await post('Private unrelated message')
  await post('Checkout test plan')
  await page
    .locator('.team-message')
    .filter({ hasText: 'Checkout test plan' })
    .getByRole('button', { name: 'Reply', exact: true })
    .click()
  await post('Exclude this detail')
  await post('Use a partial discount')
  await field.fill('@Builder @Reviewer Which assertion would fail?')
  await page.getByRole('button', { name: 'Ask both' }).click()
  const dialog = page.getByRole('dialog', { name: 'Thread context' })
  await expect(dialog.getByText('3 included')).toBeVisible()
  await dialog.getByRole('checkbox', { name: 'Include reply 1 from You' }).click()
  await expect(dialog.getByText('2 included')).toBeVisible()
  expect(requests).toHaveLength(0)
  await dialog.getByRole('button', { name: 'Send to Builder → Reviewer' }).click()
  const answers = page
    .locator('[data-chat-receipt^="discussion-"] p')
    .filter({ hasText: /^Factory ready$/ })
  await expect(answers).toHaveCount(2, { timeout: 20000 })
  expect(requests).toHaveLength(2)
  for (const request of requests) {
    expect(request.access).toBe('read-only')
    expect(request.prompt).toContain('Checkout test plan')
    expect(request.prompt).toContain('Use a partial discount')
    expect(request.prompt).not.toContain('Exclude this detail')
    expect(request.prompt).not.toContain('Private unrelated')
  }
  expect(requests[1].prompt).toContain('Builder: **Factory** ready')
  await page.setViewportSize({ width: 320, height: 800 })
  await field.fill('@Tester How do we verify it?')
  await page.getByRole('button', { name: 'Ask in thread' }).click()
  await expect(dialog.getByText('6 included')).toBeVisible()
  await dialog.getByRole('button', { name: 'Send to Tester' }).click()
  await expect(answers).toHaveCount(3, { timeout: 10000 })
  expect(requests[2].prompt).toContain('Which assertion would fail?')
  expect(requests[2].prompt).toContain('**Factory** ready')
  expect(requests[2].session.handoff.discussion).not.toBe(requests[0].session.handoff.discussion)
  await page.reload()
  await page.getByLabel('Open navigation').click()
  await page.getByRole('menuitem', { name: 'Team chat' }).click()
  const answer = page.locator('[data-chat-receipt^="discussion-"]').last()
  await expect(answer.locator('.quoted-note, .reply-rail')).toHaveCount(0)
  await answer.getByTitle('Reply to thread').click()
  await expect(page.getByLabel('Clear reply target')).toBeVisible()
  await expect(answers).toHaveCount(3)
  expect(requests).toHaveLength(3)
})
