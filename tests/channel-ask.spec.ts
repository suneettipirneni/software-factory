import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
test('Post only stays local and Enter addresses channel mentions, then the two replies use the same thread', async ({
  page,
}) => {
  const sent: Array<{
    access: string
    prompt: string
    session: {
      handoff: { channel: string; discussion: string; turn: number; limit: number | null }
    }
  }> = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) sent.push(r.postDataJSON())
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('@Builder FYI, local only')
  await page.getByRole('button', { name: 'Post only' }).click()
  await expect(field).toHaveText('')
  await expect(page.getByText('@Builder FYI, local only', { exact: true })).toBeVisible()
  await expect(page.getByText('Local note', { exact: true })).toBeVisible()
  await page.evaluate('window.__factoryFlushWrites()')
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(page.getByText('Local note', { exact: true })).toBeVisible()
  expect(sent).toHaveLength(0)
  await page.setViewportSize({ width: 320, height: 800 })
  await field.fill('@Reviewer What did I miss?')
  const ask = page.getByRole('button', { name: 'Ask in channel' })
  await expect(ask).toBeVisible()
  expect(
    await page.locator('.team-ask').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1)
  await field.press('Enter')
  const answers = page
    .locator('[data-chat-receipt^="discussion-"] p')
    .filter({ hasText: /^Factory ready$/ })
  await expect(answers).toHaveCount(1)
  await expect(page.locator('.team-channels .unread-count')).toHaveCount(0)
  expect(sent[0].prompt).not.toContain('FYI')
  expect(sent[0].prompt).toContain('#general')
  await page.setViewportSize({ width: 1240, height: 850 })
  await field.fill('@Builder @Reviewer What should we fix?')
  await page.getByRole('button', { name: 'Ask both' }).click()
  await expect(answers).toHaveCount(3, { timeout: 18000 })
  expect(sent).toHaveLength(3)
  expect(sent.every((r) => r.access === 'read-only')).toBe(true)
  expect(sent.map((r) => r.session.handoff.limit)).toEqual([1, null, null])
  expect(sent[1].prompt).toContain('Address @Reviewer')
  expect(sent[2].prompt).toContain('Builder: **Factory** ready')
  expect(sent[2].session.handoff).toMatchObject({
    channel: 'general',
    turn: 2,
    discussion: sent[1].session.handoff.discussion,
  })
  await expect(page.locator('.team-channels .unread-count')).toHaveCount(0)
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(answers).toHaveCount(3)
  expect(sent).toHaveLength(3)
  const relay = page.locator('.quoted-note').filter({ hasText: 'Builder' })
  await expect(relay).toHaveCount(1)
  await expect(relay.locator('b')).toHaveText('Factory')
  await page.getByLabel('View exchange · 3 messages').last().click()
  const preview = page.getByLabel('Team exchange', { exact: true })
  await expect(preview.getByRole('button')).toHaveCount(3)
  await expect(preview).toContainText('What should we fix?')
  await expect(preview.locator('b')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 320, height: 800 })
  await expect(relay).toHaveCSS('display', 'flex')
  expect(await relay.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(320)
  await relay.click()
  await expect(page.locator('[data-jump=true]')).toContainText('Builder')
})

test('a fresh question can bring the first speaker back, and a conclusion ends the discussion even after reload', async ({
  page,
}) => {
  const turns: number[] = []
  page.on('request', (r) => {
    if (!r.url().endsWith('/api/start')) return
    const { session } = r.postDataJSON()
    turns.push(session.handoff.turn)
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const editor = page.getByLabel('Team message', { exact: true })
  await editor.fill('@Builder @Reviewer Audit the cart adjustments')
  await editor.press('Enter')
  const conclusion = page.getByText('The balance is clamped at zero.', { exact: true })
  await expect(conclusion).toBeVisible({ timeout: 18000 })
  expect(turns).toEqual([1, 2, 3])
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(conclusion).toBeVisible()
  expect(turns).toEqual([1, 2, 3])
})

test('an ordinary channel post stays in the channel while a targeted note reaches the next speaker', async ({
  page,
}) => {
  const calls: string[] = []
  let admit!: () => void
  const gate = new Promise<void>((resolve) => {
    admit = resolve
  })
  await page.route('**/api/start', async (route) => {
    calls.push(route.request().postDataJSON().prompt)
    if (calls.length === 1) await gate
    await route.continue()
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page.setViewportSize({ width: 320, height: 820 })
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('@Builder @Reviewer What should we check?')
  await page.getByRole('button', { name: 'Ask both' }).click()
  try {
    await expect.poll(() => calls.length).toBe(1)
    await expect(field).toHaveText('')
    await field.fill('Unrelated release reminder')
    await page.getByRole('button', { name: 'Post', exact: true }).click()
    await expect(field).toHaveText('')
    const local = page.locator('.team-message').filter({ hasText: 'Unrelated release reminder' })
    await expect(local).not.toHaveClass(/reply/)
    await field.fill('Include tax rounding')
    const guide = page.getByRole('button', { name: 'Guide Reviewer', exact: true })
    await expect(guide).toBeInViewport()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/guide-channel.png' })
    await guide.click()
    await expect(field).toHaveText('')
    await expect(page.getByText('Guidance → Reviewer')).toBeVisible()
  } finally {
    admit()
  }
  await expect.poll(() => calls.length, { timeout: 15000 }).toBe(2)
  expect(calls[1]).toContain('Include tax rounding')
  expect(calls[1]).toContain('Builder: **Factory** ready')
  expect(calls.join('')).not.toContain('Unrelated release reminder')
})

test('pick two agents, reverse the order and edit a draft without starting work', async ({
  page,
}) => {
  const starts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.postDataJSON().prompt)
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const draft = page.getByLabel('Team message', { exact: true })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await draft.fill('Which check failed?')
  await button('Choose agents').click()
  const picker = page.getByRole('dialog', { name: 'Choose agents' })
  await picker.getByLabel('Find agents').fill('Build')
  await picker.getByRole('button', { name: 'Builder' }).click()
  await picker.getByLabel('Find agents').clear()
  await picker.getByRole('button', { name: 'Tester' }).click()
  await expect(picker.getByRole('button', { name: 'Reviewer' })).toBeDisabled()
  await button('Reverse reply order').click()
  await expect(picker.getByRole('status')).toHaveText('Tester → Builder')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/choose-agents.png' })
  await button('Apply mentions').click()
  await expect(draft).toHaveText('@Tester @Builder Which check failed?')
  await expect(draft).toBeFocused()
  await expect(button('Post only')).toBeVisible()
  await expect(button('Ask both')).toBeVisible()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/ask-or-post.png' })
  await button('Choose agents').click()
  await picker.getByRole('button', { name: 'Builder' }).click()
  await page.keyboard.press('Escape')
  await expect(draft).toHaveText('@Tester @Builder Which check failed?')
  await button('Post only').click()
  await expect(draft).toHaveText('')
  expect(starts).toHaveLength(0)
})

test('choosing an agent before typing keeps the caret after the mention and requires Ask', async ({
  page,
}) => {
  const starts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.postDataJSON().prompt)
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const editor = page.getByLabel('Team message', { exact: true })
  await button('Choose agents').click()
  await page
    .getByRole('dialog', { name: 'Choose agents' })
    .getByRole('button', { name: 'Reviewer', exact: true })
    .click()
  await button('Apply mentions').click()
  await expect(editor).toBeFocused()
  await expect(button('Ask in channel')).toHaveCount(0)
  await page.keyboard.type('Where is the bug?')
  await expect(editor).toHaveText('@Reviewer Where is the bug?')
  expect(starts).toHaveLength(0)
  await button('Ask in channel').click()
  await expect(
    page.locator('[data-chat-receipt^="discussion-"] p').filter({ hasText: /^Factory ready$/ }),
  ).toBeVisible()
  expect(starts).toHaveLength(1)
  expect(starts[0]).toContain('Where is the bug?')
})

test('a completed answer keeps supporting findings in its original thread', async ({ page }) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page
    .getByLabel('Team message', { exact: true })
    .fill('@Builder Report a supporting finding')
  await page.getByRole('button', { name: 'Ask in channel' }).click()
  await expect(page.getByText('Clamp the final total at zero.', { exact: true })).toBeVisible({
    timeout: 18000,
  })
  const finding = page.getByText('The discount exceeds the price.', { exact: true })
  await expect(finding).toHaveCount(0)
  await page.getByRole('button', { name: '1 reply · 1 note' }).click()
  await expect(finding).toBeVisible()
  await expect(page.getByText('Clamp the final total at zero.', { exact: true })).toBeVisible()
})

test('switching channels preserves folded findings and unread navigation opens the exact note', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page
    .getByLabel('Team message', { exact: true })
    .fill('@Builder Report a supporting finding')
  await page.getByRole('button', { name: 'Ask in channel' }).click()
  await expect(page.getByText('Clamp the final total at zero.', { exact: true })).toBeVisible({
    timeout: 18000,
  })
  const unread = page.getByRole('button', { name: 'Unread messages · 1', exact: true })
  await expect(unread).toBeVisible()
  const channels = page.locator('.team-channels')
  await channels.getByRole('button', { name: /engineering/ }).click()
  await channels.getByRole('button', { name: /general/ }).click()
  await unread.click()
  const menu = page.getByRole('dialog', { name: 'Unread messages' })
  await menu.getByRole('button', { name: /discount exceeds/ }).click()
  await expect(page.locator('.team-message[data-jump]')).toContainText(
    'The discount exceeds the price.',
  )
  await expect(page.locator('.team-message[data-jump]')).toBeFocused()
  await expect(channels.locator('.unread-count')).toHaveCount(0)
})

test('a mistyped recipient keeps the draft until corrected or explicitly posted', async ({
  page,
}) => {
  const starts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.postDataJSON().prompt)
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('@Buildre can you check this?')
  await field.press('Enter')
  await expect(field).toHaveText('@Buildre can you check this?')
  await expect(page.getByText(/Choose a matching @agent/)).toBeVisible()
  await page.getByRole('button', { name: 'Post only', exact: true }).click()
  await expect(field).toHaveText('')
  expect(starts).toHaveLength(0)
})
