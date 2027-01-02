import { legacyLibrary } from '../src/workspace/agentProfiles'
import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
test('direct messages launch once, use prior answers after reload and stay separate from other agents', async ({
  page,
}) => {
  const requests: Array<{ prompt: string; access: string }> = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) requests.push(r.postDataJSON())
  })
  await page.goto('/')
  const enter = async (name: string) => {
    await page.getByTitle('Message ' + name, { exact: true }).click()
  }
  await page.getByTitle('Team', { exact: true }).click()
  await enter('Builder')
  const field = page.getByLabel('Team message', { exact: true })
  await field.fill('Why is checkout slow?')
  await field.press('Enter')
  await expect(page.getByText('Factory ready', { exact: true })).toBeVisible()
  await expect(page.getByText('Send to Builder · Read only')).toBeVisible()
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await enter('Builder')
  await expect(page.getByText('Factory ready', { exact: true })).toBeVisible()
  await field.fill('Where would you measure that?')
  await field.press('Enter')
  await expect(page.getByText('Factory ready', { exact: true })).toHaveCount(2)
  await enter('Reviewer')
  await expect(page.getByText('Why is checkout slow?')).toHaveCount(0)
  await field.fill('What would you check?')
  await field.press('Enter')
  await expect(page.getByText('Factory ready', { exact: true })).toBeVisible()
  const reply = page.locator('[data-chat-receipt^="discussion-"]')
  await reply.getByTitle('Open transcript for Reviewer').click()
  await expect(page.locator('.inspector .turn:focus')).toContainText('Factory ready')
  expect(requests).toHaveLength(3)
  expect(requests[1].prompt).toContain('Why is checkout slow?')
  expect(requests[1].prompt).toContain('**Factory** ready')
  expect(requests[2].prompt).not.toContain('Why is checkout slow?')
  expect(requests.every((r) => r.access === 'read-only')).toBe(true)
})

test('a handoff opens a quoted direct draft without auto-sending or overwriting a draft', async ({
  page,
  baseURL,
}) => {
  const repo = (
    await (
      await page.request.post('/api/info', {
        headers: { Origin: baseURL!, 'X-Factory': '1' },
        data: {},
      })
    ).json()
  ).project
  const job = crypto.randomUUID()
  const message = 'Missing the boundary check'
  const goal = {
    repo,
    id: 'test',
    title: 'Fix carts',
    steps: [
      {
        id: 571,
        role: 'Builder',
        job,
        agent: 'Builder',
        cycle: 1,
        commands: [],
        files: [],
        teamUpdates: [
          {
            id: crypto.randomUUID(),
            kind: 'handoff',
            job,
            repo,
            source: 571,
            body: message,
            author: 'Builder',
            created: 10,
          },
        ],
      },
    ],
    cycle: 1,
    budget: 1,
    status: 'review',
    checks: [],
    started: 1,
  }
  const t = {
    id: 571,
    job,
    repo,
    source: 'Codex',
    agent: 'Codex',
    profile: 'Builder',
    goalRole: 'Builder',
    goal: 'test',
    title: 'Fix carts',
    stage: 'Review',
    entries: [],
    createdAt: 1,
    branch: 'main',
    seconds: 4,
  }
  await page.route('**/api/goals', (r) => r.fulfill({ json: [goal] }))
  await page.route('**/api/state', (r) =>
    r.fulfill({
      json: r.request().postDataJSON().key
        ? { revision: '1' }
        : { tasks: [t], library: legacyLibrary() },
    }),
  )
  let launches = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) launches++
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const ask = page.getByTitle('Ask Builder about this update')
  await ask.click()
  const field = page.getByLabel('Team message', { exact: true })
  await expect(field).toHaveText('> ' + message + '\n\n')
  await field.fill('Keep my question')
  await page.locator('.team-channels button').filter({ hasText: 'general' }).click()
  await ask.click()
  await expect(field).toHaveText('Keep my question')
  expect(launches).toBe(0)
})

test('queued direct follow-ups wait for the answer and never cross agents', async ({ page }) => {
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
  const enter = (agent: string) => page.getByTitle('Message ' + agent, { exact: true }).click()
  const field = page.getByLabel('Team message', { exact: true })
  const send = async (text: string) => {
    await field.fill(text)
    await field.press('Enter')
    await expect(field).toHaveText('')
  }
  await enter('Builder')
  try {
    await send('Inspect the tax parser')
    await expect.poll(() => prompts.length).toBe(1)
    await expect(page.getByRole('status', { name: 'Waiting for Builder' })).toBeVisible()
    await send('How do we test that?')
    await expect(page.getByText('Reply queued · Builder')).toBeVisible()
    await enter('Reviewer')
    await send('Review the pricing plan')
    await expect(page.getByText('Reply queued · Reviewer')).toBeVisible()
    await send('Withdraw this message')
    await page.getByRole('button', { name: 'Cancel reply' }).last().click()
    await expect(page.getByRole('button', { name: 'Cancel reply' })).toHaveCount(1)
    expect(prompts).toHaveLength(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/queued-dms.png' })
  } finally {
    release()
  }
  await expect(page.getByText('Factory ready', { exact: true })).toBeVisible({ timeout: 20000 })
  expect(prompts).toHaveLength(3)
  expect(prompts[1]).toContain('Inspect the tax parser')
  expect(prompts[1]).toContain('**Factory** ready')
  expect(prompts[1]).toContain('How do we test that?')
  expect(prompts[1]).not.toContain('pricing plan')
  expect(prompts[2]).toContain('Review the pricing plan')
  expect(prompts[2]).not.toMatch(/tax parser|Withdraw|test that/)
  await enter('Builder')
  await expect(page.getByText('Factory ready', { exact: true })).toHaveCount(2)
})

test('a direct answer repeating a finding appears once across reloads', async ({ page }) => {
  await page.goto('/')
  for (const pass of ['send', 'reload']) {
    if (pass === 'reload') await page.reload()
    await page.getByTitle('Team', { exact: true }).click()
    await page.getByTitle('Message Builder', { exact: true }).click()
    if (pass === 'send') {
      const field = page.getByLabel('Team message', { exact: true })
      await field.fill('Report a supporting finding and repeat as answer')
      await field.press('Enter')
    }
    const body = 'The discount exceeds the price.'
    await expect(page.locator('[data-chat-receipt^="discussion-"]')).toContainText(body)
    await expect(page.getByText(body, { exact: true })).toHaveCount(1)
  }
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/direct-echo.png' })
  await page.getByRole('button', { name: 'Team inbox', exact: true }).click()
  await expect(
    page.locator('.inbox-subject').filter({ hasText: 'The discount exceeds the price.' }),
  ).toHaveCount(1)
})
