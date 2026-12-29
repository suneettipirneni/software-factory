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
  await expect(page.getByText('Send to Builder · Read-only Codex turn')).toBeVisible()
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
    r.fulfill({ json: r.request().postDataJSON().key ? { revision: '1' } : { tasks: [t] } }),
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
  await expect(field).toHaveValue('> ' + message + '\n\n')
  await field.fill('Keep my question')
  await page.locator('.team-channels button').filter({ hasText: 'general' }).click()
  await ask.click()
  await expect(field).toHaveValue('Keep my question')
  expect(launches).toBe(0)
})
