import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'

test('a public message gets one typed reply and a delayed response stays with its question', async ({
  page,
}) => {
  const requests: {
    prompt: string
    access: string
    session: { handoff: { discussion: string } }
  }[] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/start', async (route) => {
    requests.push(route.request().postDataJSON())
    if (requests.length === 1) await gate
    await route.continue()
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const typing = page.locator('[data-presence]')
  const replies = page.locator('[data-chat-receipt^="discussion-"]')
  const shot = async (name: string) => {
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/' + name + '.png' })
  }
  await field.fill('How should we test refunds?')
  await expect(button('Send to Lead')).toBeVisible()
  await field.press('Enter')
  try {
    await expect(typing).toBeVisible()
    await expect(page.locator('[data-presence=waiting] + .team-composer')).toBeVisible()
    await expect(page.getByRole('status', { name: 'Waiting for Lead' })).toBeVisible()
    await expect(page.locator('.team-conversation')).not.toContainText(
      /Waiting for Codex|is replying|Connecting to Codex/,
    )
    await expect(page.locator('.team-timeline')).toHaveCSS('display', 'grid')
    const layout = await page.locator('.team-timeline > .team-message').evaluateAll((rows) =>
      rows.map((row) => ({
        grid: getComputedStyle(row).gridTemplateColumns,
        avatar: row.querySelector('.portrait')!.getBoundingClientRect().left,
        name: row.querySelector('header strong')!.getBoundingClientRect().left,
      })),
    )
    expect(layout).toHaveLength(2)
    expect(layout.every((row) => row.grid.startsWith('subgrid'))).toBeTruthy()
    expect(layout[1]).toEqual(layout[0])
    await expect(page.locator('[data-live-reply] .reply-rail')).toHaveCount(0)
    await expect.poll(() => requests.length).toBe(1)
    const switchRoom = async (name: string) => {
      await page.locator('.team-channels').getByRole('button', { name, exact: true }).click()
      await expect(page.getByRole('group', { name: 'Conversation view' })).toHaveCount(1)
      await expect(page.getByRole('status', { name: 'Lead is typing' })).toHaveCount(0)
    }
    await switchRoom('engineering')
    await expect(typing).toHaveCount(0)
    await switchRoom('general')
    await expect(typing).toHaveAttribute('data-presence', 'waiting')
    await field.fill('Unrelated scheduled maintenance')
    await button('Post').click()
    await expect(field).toHaveText('')
    await expect(page.locator('[data-live-reply]').locator('.quoted-note')).toContainText(
      'test refunds',
    )
    await shot('channel-typing')
  } finally {
    release()
  }
  await expect(replies).toHaveCount(1, { timeout: 12000 })
  await expect(typing).toHaveCount(0)
  await expect(replies.locator('.quoted-note')).toContainText('test refunds')
  await shot('channel-reply')
  await replies.getByTitle('Reply to thread').click()
  await expect(page.getByLabel('Clear reply target')).toBeVisible()
  await field.fill('Which edge case matters?')
  await button('Send to Lead').click()
  await expect(replies).toHaveCount(2, { timeout: 12000 })
  expect(requests[1].prompt).toContain('"replyTarget":true')
  expect(requests[1].prompt).toContain('Which edge case matters?')
  expect(requests[1].prompt).toContain('How should we test refunds?')
  expect(requests[1].prompt).not.toContain('Unrelated scheduled maintenance')
  expect(requests[1].session.handoff.discussion).not.toEqual(requests[0].session.handoff.discussion)
  expect(requests.every((r) => r.access === 'read-only')).toBeTruthy()
  await shot('channel-followup')
  await expect(replies.last().locator('.quoted-note, .reply-rail')).toHaveCount(0)
  await expect(replies.last()).not.toHaveClass(/\breply\b/)
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(replies).toHaveCount(2)
  expect(requests).toHaveLength(2)
})

test('starting a discussion from a reply keeps both speakers inside that thread', async ({
  page,
}) => {
  const starts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.postDataJSON().prompt)
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const editor = page.getByLabel('Team message')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await editor.fill('Do not include this separate topic')
  await click('Post')
  await editor.fill('Use tax-inclusive prices')
  await click('Post')
  await page
    .locator('.team-message')
    .filter({ hasText: 'Use tax-inclusive' })
    .getByTitle('Reply to thread')
    .click()
  await editor.fill('Which boundary case matters?')
  await click('Start discussion')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Replies stay in this thread')
  await dialog.getByLabel('Turn limit').click()
  await page.getByRole('option', { name: '2', exact: true }).click()
  await click('Run 2 read-only turns')
  await expect(page.getByText(/Discussion finished after 2 turns/)).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.team-message').first()).toContainText('Use tax-inclusive prices')
  expect(starts).toHaveLength(2)
  for (const prompt of starts) {
    expect(prompt).toContain('Use tax-inclusive prices')
    expect(prompt).toContain('Which boundary case matters?')
    expect(prompt).not.toContain('Do not include')
  }
})

test('sending while an agent types queues the next response and cancel removes just that reply', async ({
  page,
}) => {
  const prompts: string[] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/start', async (route) => {
    prompts.push(route.request().postDataJSON().prompt)
    if (prompts.length === 1) await gate
    await route.continue()
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  const send = async (question: string) => {
    await field.fill(question)
    await field.press('Enter')
    await expect(field).toHaveText('')
  }
  await send('Check refunds')
  try {
    await expect(page.locator('[data-presence]')).toBeVisible()
    await send('Check invoices')
    await send('Cancel this check')
    const queued = page.getByText('Reply queued · Lead')
    await expect(queued).toHaveCount(2)
    await page
      .locator('.team-message')
      .filter({ hasText: 'Cancel this check' })
      .getByRole('button', { name: 'Cancel reply' })
      .click()
    await expect(queued).toHaveCount(1)
    expect(prompts).toHaveLength(1)
  } finally {
    release()
  }
  const replies = page.locator('[data-chat-receipt^="discussion-"]')
  await expect(replies).toHaveCount(2, { timeout: 15000 })
  await expect(replies.first().locator('.quoted-note')).toContainText('Check refunds')
  await expect(replies.last().locator('.quoted-note')).toContainText('Check invoices')
  expect(prompts).toHaveLength(2)
  expect(prompts[1]).toContain('Check invoices')
  expect(prompts[1]).not.toContain('Check refunds')
  expect(prompts.join('')).not.toContain('Cancel this check')
})

test('a long message remains keyboard scrollable while its save is pending', async ({ page }) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  const text = 'Review each proposed change. '.repeat(180).trim()
  await field.fill(text)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/state', async (route) => {
    if (route.request().postDataJSON()?.key === 'team') await gate
    await route.continue()
  })
  try {
    await page.getByRole('button', { name: 'Post', exact: true }).click()
    await expect(field).toHaveAttribute('aria-readonly', 'true')
    await expect(field).toHaveAttribute('tabindex', '0')
    await field.focus()
    await expect(field).toBeFocused()
    expect(await field.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    await field.press('Home')
    await expect.poll(() => field.evaluate((el) => el.scrollTop)).toBe(0)
    await field.press('PageDown')
    await expect.poll(() => field.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await field.press('x')
    await expect(field).toHaveText(text)
  } finally {
    release()
  }
  await expect(field).toHaveText('')
})

test('a quoted reply queues behind unrelated work and retains only its selected exchange', async ({
  page,
}) => {
  const prompts: string[] = []
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/start', async (route) => {
    prompts.push(route.request().postDataJSON().prompt)
    if (prompts.length === 2) await hold
    await route.continue()
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  const receipts = page.locator('[data-chat-receipt^="discussion-"]')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await field.fill('Which parser handles this invoice?')
  await field.press('Enter')
  await expect(receipts).toHaveCount(1, { timeout: 15000 })
  try {
    await field.fill('Check deployment manifests')
    await field.press('Enter')
    await expect.poll(() => prompts.length).toBe(2)
    await receipts.getByTitle('Reply to thread').click()
    await field.fill('What about missing invoice dates?')
    await button('Queue for Lead').click()
    await expect(page.getByText('Reply queued · Lead')).toBeVisible()
    await expect(field).toHaveText('')
    await field.fill('Later note for humans only')
    await button('Post only').click()
    await expect(field).toHaveText('')
    expect(prompts).toHaveLength(2)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/queued-thread.png' })
  } finally {
    release()
  }
  await expect(receipts).toHaveCount(2, { timeout: 20000 })
  expect(prompts).toHaveLength(3)
  expect(prompts[2]).toContain('Which parser handles this invoice?')
  expect(prompts[2]).toContain('"replyTarget":true')
  expect(prompts[2]).toContain('What about missing invoice dates?')
  expect(prompts[2]).not.toMatch(/deployment manifests|Later note/)
  await expect(receipts.last().locator('.quoted-note')).toContainText('missing invoice dates')
})

test('a reply stays with the original agent when another profile takes its former name', async ({
  page,
  baseURL,
}) => {
  const sessions: Array<{ profileId: string }> = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/start')) sessions.push(request.postDataJSON().session)
  })
  const team = () => page.getByTitle('Team', { exact: true }).click()
  const builder = { kind: 'Agents', id: 'build', name: 'Builder', body: 'Review the code.' }
  async function replaceLibrary(renamed: boolean) {
    const response = await page.request.post('/api/state', {
      headers: { Origin: baseURL!, 'X-Factory': '1' },
      data: {
        key: 'library',
        value: [
          { ...builder, id: 'replacement' },
          ...(renamed ? [{ ...builder, name: 'Ada' }] : []),
        ],
      },
    })
    expect(response.ok()).toBeTruthy()
    await page.reload()
    await team()
  }
  await page.goto('/')
  await team()
  const field = page.getByLabel('Team message', { exact: true })
  const answers = page.locator('[data-chat-receipt^="discussion-"]')
  await field.fill('@Builder Inspect the invoice')
  await page.getByRole('button', { name: 'Ask in channel' }).click()
  await expect(answers).toHaveCount(1, { timeout: 15000 })
  await page.evaluate('window.__factoryFlushWrites()')
  await replaceLibrary(true)
  await answers.first().getByTitle('Reply to thread').click()
  await field.fill('What would you change?')
  await expect(page.getByText('Replying to Ada (formerly Builder)')).toBeVisible()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/renamed-recipient.png' })
  await page.getByRole('button', { name: 'Send to Ada' }).click()
  await expect(answers).toHaveCount(2, { timeout: 15000 })
  expect(sessions.map((s) => s.profileId)).toEqual(['build', 'build'])
  await page.evaluate('window.__factoryFlushWrites()')
  await replaceLibrary(false)
  await answers.first().getByTitle('Reply to thread').click()
  await field.fill('Check that again')
  await expect(page.getByText(/original agent is unavailable/)).toBeVisible()
  await field.press('Enter')
  await expect(field).toHaveText('Check that again')
  await page.getByRole('button', { name: 'Post only' }).click()
  await expect(field).toHaveText('')
  expect(sessions).toHaveLength(2)
})

test('Enter queues a named pair, then continues the last agent’s answer in place', async ({
  page,
}) => {
  const sent: string[] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/start', async (route) => {
    sent.push(route.request().postDataJSON().prompt)
    if (sent.length === 1) await gate
    await route.continue()
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  const replies = page.locator('[data-chat-receipt^="discussion-"]')
  await field.fill('@Lead Check prices')
  await field.press('Enter')
  try {
    await expect(page.getByRole('status', { name: 'Waiting for Lead' })).toBeVisible()
    await field.fill('@Builder @Reviewer Check the discount')
    await field.press('Enter')
    await expect(field).toHaveText('')
    await expect.poll(() => sent.length).toBe(1)
  } finally {
    release()
  }
  await expect(replies).toHaveCount(3, { timeout: 30000 })
  await field.fill('What if we swap those?')
  await expect(page.getByText('Continuing with Reviewer', { exact: true })).toBeVisible()
  await page.getByLabel('Clear reply target').click()
  await expect(page.getByLabel('Send to Lead', { exact: true })).toBeVisible()
  await field.fill('')
  await field.fill('Why is that?')
  await expect(page.getByLabel('Send to Reviewer', { exact: true })).toBeVisible()
  await field.press('Enter')
  await expect(replies).toHaveCount(4, { timeout: 15000 })
  expect(sent).toHaveLength(4)
  expect(sent[3]).toContain('"replyTarget":true')
  expect(sent[3]).toContain('Check the discount')
  expect(sent[3]).not.toContain('Check prices')
})

test('an in-flight follow-up waits for the named agent and uses only their answer', async ({
  page,
}) => {
  const calls: { prompt: string; origin: { reporter: string } }[] = []
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let continueSecond!: () => void
  const second = new Promise<void>((resolve) => {
    continueSecond = resolve
  })
  await page.route('**/api/start', async (route) => {
    calls.push(route.request().postDataJSON())
    if (calls.length === 1) await held
    if (calls.length === 2) await second
    await route.continue()
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('@Builder Inspect the refund calculation')
  await field.press('Enter')
  try {
    await expect(page.getByRole('status', { name: 'Waiting for Builder' })).toBeVisible()
    await field.fill('What if the price is negative?')
    await expect(page.getByText('Follow up with Builder')).toBeVisible()
    await page.getByLabel('Clear reply target').click()
    await expect(page.getByRole('button', { name: 'Queue for Lead' })).toBeVisible()
    await field.fill('')
    await field.fill('What if the price is zero?')
    await expect(page.getByRole('button', { name: 'Queue for Builder' })).toBeVisible()
    await field.press('Enter')
    await expect(page.getByText('Reply queued · Builder')).toBeVisible()
    await field.fill('Unrelated billing data')
    await page.getByRole('button', { name: 'Post', exact: true }).click()
    expect(calls).toHaveLength(1)
  } finally {
    release()
  }
  try {
    await expect.poll(() => calls.length, { timeout: 15000 }).toBe(2)
    await field.fill('And if it is below zero?')
    await page.getByLabel('Preview reply context').click()
    const preview = page.getByRole('dialog', { name: 'Reply context' })
    await expect(preview).toContainText('Inspect the refund calculation')
    await expect(preview).toContainText('What if the price is zero?')
    await expect(preview).not.toContainText('Unrelated billing data')
    await page.keyboard.press('Escape')
    await expect(page.getByText('Follow up with Builder')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Queue for Builder' })).toBeVisible()
    await field.press('Enter')
    await expect(page.getByText('Reply queued · Builder')).toBeVisible()
  } finally {
    continueSecond()
  }
  await expect(page.locator('[data-chat-receipt^="discussion-"]')).toHaveCount(3, {
    timeout: 18000,
  })
  expect(calls.map((c) => c.origin.reporter)).toEqual(['Builder', 'Builder', 'Builder'])
  expect(calls[2].prompt.match(/\*\*Factory\*\* ready/g)).toHaveLength(2)
  expect(calls[2].prompt).toContain('What if the price is zero?')
  expect(calls[2].prompt).toContain('And if it is below zero?')
  expect(calls[2].prompt).not.toContain('Unrelated billing data')
  expect(calls[1].prompt).toContain('Inspect the refund calculation')
  expect(calls[1].prompt).toContain('**Factory** ready')
  expect(calls[1].prompt).toContain('"replyTarget":true')
  expect(calls[1].prompt).toContain('What if the price is zero?')
  expect(calls[1].prompt).not.toContain('Unrelated billing data')
})

test('a new colleague can recap general across a reload without local posts, another channel or DMs', async ({
  page,
}) => {
  const prompts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) prompts.push(r.postDataJSON().prompt)
  })
  await page.goto('/')
  const team = () => page.getByTitle('Team', { exact: true }).click()
  await team()
  const field = page.getByLabel('Team message', { exact: true })
  const answers = page.locator('[data-chat-receipt^="discussion-"]')
  const send = async (text: string, count: number) => {
    await field.fill(text)
    await field.press('Enter')
    await expect(answers).toHaveCount(count, { timeout: 15000 })
  }
  const channel = (name: string) =>
    page.locator('.team-channels').getByRole('button', { name, exact: true }).click()
  await page.getByTitle('Message Reviewer', { exact: true }).click()
  await send('DM only Tangerine', 1)
  await channel('engineering')
  await send('Engineering only Cottonwood', 1)
  await channel('general')
  await field.fill('@Lead Local only Juniper')
  await page.getByRole('button', { name: 'Post only' }).click()
  await expect(field).toHaveText('')
  await send('Our app is Finch', 1)
  await send('@Builder The pilot starts Friday', 2)
  await send('Actually make it Monday', 3)
  await page.evaluate('window.__factoryFlushWrites()')
  await page.reload()
  await team()
  await send('@Reviewer What have we talked about so far in general?', 4)
  expect(prompts).toHaveLength(6)
  expect(prompts.at(-1)).toMatch(
    /Our app is Finch.*The pilot starts Friday.*Actually make it Monday/s,
  )
  expect(prompts.at(-1)).toContain('"author":"Builder","body":"**Factory** ready"')
  expect(prompts.at(-1)).not.toMatch(/Tangerine|Cottonwood|Juniper/)
  await expect(page.locator('[data-reply]').filter({ hasText: /\d+ repl/ })).toHaveCount(0)
  await expect(page.locator('.reply-rail,.quoted-note,.thread-context,.chat-session')).toHaveCount(
    0,
  )
  await expect(answers.last().getByTitle('Open transcript for Reviewer')).toHaveCount(1)
  await expect(page.getByTitle('Back to channel')).toHaveCount(0)
})

test('a room question invites distinct perspectives while duplicate answers stay silent', async ({
  page,
}) => {
  const starts: { prompt: string; access: string; session: { profileId: string } }[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.postDataJSON())
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  const answers = page.locator('[data-chat-receipt^="discussion-"]')
  await field.fill('Hey team, any ideas for a smoother checkout?')
  await expect(page.getByRole('button', { name: 'Send to team' })).toBeVisible()
  await expect(page.getByText('Lead and Builder can weigh in')).toBeVisible()
  await page.getByRole('button', { name: 'Just Lead' }).click()
  await expect(field).toContainText('@Lead Hey team')
  await expect(page.getByRole('button', { name: 'Ask in channel' })).toBeVisible()
  expect(starts).toHaveLength(0)
  await field.fill('Hey team, any ideas for a smoother checkout?')
  await field.press('Enter')
  await expect.poll(() => starts.length, { timeout: 15000 }).toBe(2)
  await expect(page.locator('[data-live-reply]')).toHaveCount(0, { timeout: 15000 })
  expect(starts.every((r) => r.access === 'read-only')).toBe(true)
  expect(starts[0].session.profileId).not.toEqual(starts[1].session.profileId)
  expect(starts[1].prompt).toContain('**Factory** ready')
  await expect(answers).toHaveCount(1)
  await expect(page.locator('.reply-rail,.quoted-note,.thread-context')).toHaveCount(0)
  await field.fill('@here thanks all, that answered it!')
  await field.press('Enter')
  await expect(field).toHaveText('')
  await expect(page.getByText('@here thanks all, that answered it!', { exact: true })).toBeVisible()
  await field.fill('@Reviewer hey team, any other thoughts?')
  await field.press('Enter')
  await expect(answers).toHaveCount(2, { timeout: 15000 })
  expect(starts).toHaveLength(3)
  expect(starts[2].prompt).toContain('smoother checkout')
  expect(starts[2].prompt).not.toContain('[[pass]]')
})
