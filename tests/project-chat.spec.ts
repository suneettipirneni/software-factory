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
  const row = {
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
    feedback: [],
  }
  await page.route('**/api/info', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), project: repo } })
  })
  await page.route('**/api/state', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().key ? { revision: '1' } : { tasks, team: [] },
    }),
  )
  await page.route('**/api/goals', (route) => route.fulfill({ json: [row] }))
  await page.route('**/api/events', () => {})
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Active project sessions' })).toContainText('Sam')
  const quote = page.locator('.quoted-note')
  await expect(quote).toContainText('leftover balance')
  await expect(page.locator('.chat-link')).toHaveCount(1)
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
  await quote.click()
  await expect(page.getByTitle('Back to channel')).toBeVisible()
  await expect(page.locator('[data-jump=true]')).toContainText('leftover balance')
})
