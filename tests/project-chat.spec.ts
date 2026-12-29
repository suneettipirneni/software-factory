import { test, expect } from '@playwright/test'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
test('project chat follows live work and opens quoted handoffs in the right thread', async ({
  page,
}) => {
  const repo = 'local/cart'
  const goal = randomUUID()
  const created = Date.now() - 60000
  const ids = [randomUUID(), randomUUID()]
  const tasks = ['Priya', 'Eli', 'Sam'].map((profile, i) => {
    const job = randomUUID()
    const body =
      i === 0
        ? 'Eli, does checkout handle a leftover balance?'
        : 'A partial payment works. Sam, can you try an empty cart?'
    return {
      job,
      repo,
      goal,
      profile,
      agent: 'Codex',
      source: 'Codex',
      id: i + 100,
      createdAt: created + i * 1000,
      stage: i === 2 ? 'Testing' : 'Review',
      following: i === 2,
      title: 'Gift card checkout',
      seconds: 0,
      branch: 'main',
      goalRole: ['Lead', 'Builder', 'Tester'][i],
      entries:
        i === 2
          ? [{ kind: 'tool', text: 'Run node --test cart.test.mjs', toolState: 'input-available' }]
          : [
              {
                kind: 'status',
                text: body,
                teamUpdate: {
                  kind: 'handoff',
                  id: ids[i],
                  author: profile,
                  source: i + 100,
                  job,
                  repo,
                  body,
                  created: created + i * 1000 + 1,
                  replyTo: i === 1 ? ids[0] : undefined,
                },
              },
            ],
    }
  })
  const message = {
    id: 'planning',
    author: 'You',
    body: 'Add split payments',
    created: created - 1000,
  }
  const source = { channel: 'general', root: message.id, selected: message.id, messages: [message] }
  const row = {
    source,
    id: goal,
    repo,
    steps: tasks.map((t) => ({
      job: t.job,
      id: t.id,
      role: t.goalRole,
      agent: t.profile,
      cycle: 1,
      commands: [],
      files: [],
      prompt: 'check',
    })),
    status: 'running',
    cycle: 1,
    budget: 1,
    started: created,
    title: 'Gift card checkout',
    checks: [],
    feedback: [] as string[],
    guides: [] as {
      receipt: string
      promotes?: string
      job: string
      created: number
      index: number
      thread: string
    }[],
  }
  await page.route('**/api/info', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), project: repo } })
  })
  let snapshot: unknown[] = tasks
  await page.route('**/api/state', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().key
        ? { revision: '1' }
        : { tasks: snapshot, team: [{ ...message, repo, channel: source.channel }] },
    }),
  )
  const guides: unknown[] = []
  await page.route('**/api/goals', (route) => {
    const action = route.request().postDataJSON()
    if (action.action === 'guide' || action.action === 'require-check') {
      guides.push(action)
      row.guides.push({
        ...(action.action === 'require-check' ? { required: true } : {}),
        promotes: action.promotes,
        receipt: guides.length === 3 ? randomUUID() : action.receipt,
        job: action.job,
        created: Date.now(),
        index: row.feedback.length,
        thread: 'source',
      })
      row.feedback.push(action.guidance)
      return route.abort('failed')
    }
    return route.fulfill({ json: [row] })
  })
  await page.route('**/api/events', () => {})
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Active project sessions' })).toContainText('Sam')
  const quote = page.locator('.quoted-note')
  await expect(quote).toContainText('leftover balance')
  await expect(page.locator('.chat-link')).toHaveCount(0)
  await expect(
    page
      .getByRole('article', { name: 'Delivery · Gift card checkout' })
      .getByRole('button', { name: '#goals' }),
  ).toBeVisible()
  const preview = page.getByRole('button', { name: 'View exchange · 2 messages' })
  await preview.click()
  const exchange = page.getByRole('dialog', { name: 'Team exchange' })
  await expect(exchange.getByRole('button')).toHaveCount(2)
  await expect(exchange.locator('[aria-current=true]')).toBeFocused()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'exchange.png') })
  await page.keyboard.press('Escape')
  await expect(preview).toBeFocused()
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 820 })
    await expect
      .poll(() => page.locator('.team-conversation').evaluate((e) => e.scrollWidth - e.clientWidth))
      .toBeLessThan(2)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({
        path: join(process.env.FACTORY_EVIDENCE, 'project-chat-' + width + '.png'),
      })
  }
  await page.setViewportSize({ width: 1100, height: 850 })
  await page
    .locator('.team-message')
    .filter({ hasText: message.body })
    .getByRole('button', { name: /Reply|replies|1 reply/i })
    .first()
    .click()
  await expect(page.getByRole('combobox', { name: 'Delivery to guide' })).toContainText('Sam')
  await expect(quote).toContainText('leftover balance')
  const active = page.getByRole('region', { name: 'Active delivery sessions' })
  await expect(active).toContainText('node --test cart.test.mjs')
  const field = page.getByLabel('Team message', { exact: true })
  const guidance = 'Please check an empty gift card too.'
  await page.setViewportSize({ width: 320, height: 770 })
  await field.fill(guidance)
  const composer = page.locator('.team-composer')
  await expect.poll(() => composer.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'source-narrow.png') })
  await page.setViewportSize({ width: 1100, height: 850 })
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'source-chat.png') })
  await page.getByRole('button', { name: 'Guide next turn' }).click()
  await expect(field).toHaveText('')
  expect(guides).toEqual([
    {
      action: 'guide',
      receipt: expect.stringMatching(/^[a-f0-9-]{36}$/),
      id: goal,
      job: tasks[2].job,
      from: { repo, channel: 'general', root: message.id },
      guidance,
    },
  ])
  const receipt = page
    .locator('.team-message')
    .filter({ hasText: /Guidance after SF-102 → Reviewer/ })
  await expect(receipt).toHaveCount(1)
  await expect(receipt).toContainText('Queued')
  await field.fill('Retain draft on turn change')
  const upgrade = receipt.getByRole('button', { name: 'Make required' })
  await upgrade.click()
  const confirm = page.getByRole('dialog', { name: 'Make guidance required' })
  await expect(confirm).toContainText(guidance)
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(upgrade).toBeFocused()
  expect(guides).toHaveLength(1)
  await upgrade.click()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'promote-team-guidance.png') })
  await confirm.getByRole('button', { name: 'Require evidence' }).click()
  await expect(upgrade).toHaveCount(0)
  await expect(receipt).toHaveCount(0)
  await expect(page.locator('.team-message').filter({ hasText: guidance })).toHaveCount(1)
  await expect(page.getByText(/From guidance/)).toBeVisible()
  await expect(field).toContainText('Retain draft on turn change')
  await expect(
    page.locator('.team-message').filter({ hasText: 'Required check after SF-102' }),
  ).toContainText('Awaiting evidence')
  expect(guides[1]).toMatchObject({
    action: 'require-check',
    promotes: row.guides[0].receipt,
    job: row.steps[2].job,
    id: goal,
    from: { repo, channel: 'general', root: message.id },
    guidance,
  })
  row.steps[2] = { ...row.steps[2], agent: 'Alex', job: randomUUID(), id: 103 }
  await expect(page.getByText('Turn changed')).toBeVisible()
  await expect(active).toContainText('Alex')
  await expect(active).not.toContainText('Sam')
  await expect(page.getByRole('button', { name: 'Guide next turn' })).toHaveCount(0)
  await expect(field).toContainText('Retain draft')
  await page.getByRole('combobox', { name: 'Delivery to guide' }).click()
  await page.getByRole('option', { name: /Alex/ }).click()
  await expect(page.getByRole('button', { name: 'Guide next turn' })).toBeEnabled()
  expect(guides).toHaveLength(2)
  // A different operator sent the same text on the same turn. Their receipt
  // cannot acknowledge our draft when the HTTP response goes missing.
  await page.getByRole('button', { name: 'Guide next turn' }).click()
  await expect(page.getByText(/Guidance unconfirmed/)).toBeVisible()
  await expect(field).toContainText('Retain draft')
  expect(guides).toHaveLength(3)
  await field.fill('x'.repeat(501))
  await expect(page.getByRole('button', { name: 'Require check' })).toBeDisabled()
  await field.fill('Keep cents exact on partial refunds.')
  await page.getByRole('button', { name: 'Require check' }).click()
  await expect(field).toHaveText('')
  const required = page.locator('.team-message').filter({ hasText: 'Required check after SF-103' })
  await expect(required).toContainText('Awaiting evidence')
  await expect(required).toContainText('Keep cents exact')
  expect(guides[3]).toMatchObject({ action: 'require-check', job: row.steps[2].job, id: goal })
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'required-team-check.png') })
  await quote.click()
  await expect(page.getByTitle('Back to channel')).toBeVisible()
  await expect(page.locator('[data-jump=true]')).toContainText('leftover balance')
  await page.getByRole('button', { name: 'Reply from Eli', exact: true }).click()
  await expect(page.locator('[data-jump=true]')).toContainText('A partial payment works.')
  await expect(page.locator('[data-jump=true]')).toBeFocused()

  // A second response to the same question must stay individually accessible.
  const body = 'The final cent is preserved too.'
  const followUp = {
    kind: 'status',
    text: body,
    teamUpdate: {
      kind: 'finding',
      body,
      job: tasks[1].job,
      repo,
      author: 'Eli',
      source: 101,
      id: randomUUID(),
      created: created + 1200,
      replyTo: ids[0],
    },
  }
  snapshot = tasks.map((t) => (t.id === 101 ? { ...t, entries: [...t.entries, followUp] } : t))
  await page.setViewportSize({ width: 320, height: 770 })
  await page.reload()
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByTitle('Team', { exact: true }).filter({ visible: true }).click()
  const options = page.locator('.note-answers')
  await options.getByRole('button', { name: /2 replies/ }).click()
  await expect(options.locator('.note-answer')).toHaveCount(2)
  await expect
    .poll(() => page.locator('.team-conversation').evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThan(2)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'multiple-answers.png') })
  await page.getByRole('button', { name: 'View exchange · 3 messages' }).first().click()
  await exchange.getByRole('button', { name: /final cent/ }).click()
  await expect(page.locator('[data-jump=true]')).toBeFocused()
  await options.getByRole('button', { name: /2 replies/ }).click()
  await options.getByRole('button', { name: /final cent/ }).click()
  await expect(page.locator('[data-jump=true]')).toContainText(body)
})
