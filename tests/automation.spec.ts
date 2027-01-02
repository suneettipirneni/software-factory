import { openView } from './fixtures/openView'
import { expect, test } from '@playwright/test'

test('review a delayed schedule and distinguish it from manual and failed runs', async ({
  page,
  baseURL,
}) => {
  const { project: repo } = await (
    await page.request.post('/api/info', {
      headers: { Origin: baseURL!, 'X-Factory': '1' },
      data: {},
    })
  ).json()
  const now = Date.now()
  const library = [
    { id: 'build', kind: 'Agents', name: 'Builder', body: 'Check the code.', effort: 'medium' },
    {
      id: 'check',
      kind: 'Playbooks',
      name: 'Release readiness',
      body: 'Report release risks.',
      profile: 'Builder',
    },
    {
      id: 'review',
      kind: 'Automations',
      name: 'Release preflight',
      repo,
      body: 'check',
      enabled: true,
      next: now + 3600000,
      cadence: 'Hourly',
    },
  ]
  const base = {
    title: 'Release preflight',
    repo,
    profile: 'Builder',
    playbook: 'check',
    profileId: 'build',
  }
  const tasks = [
    {
      ...base,
      id: 301,
      agent: 'Codex',
      branch: 'main',
      source: 'Codex',
      title: 'Release preflight · hotfix',
      stage: 'Review',
      outcome: 'failed',
      seconds: 12,
      entries: [],
      createdAt: now - 50000,
      automation: { trigger: 'manual', id: 'review' },
    },
    {
      ...base,
      id: 302,
      agent: 'Codex',
      branch: 'main',
      source: 'Codex',
      stage: 'Review',
      outcome: 'completed',
      seconds: 15,
      entries: [],
      createdAt: now - 80000,
      automation: { trigger: 'manual', id: 'review' },
    },
    {
      ...base,
      id: 303,
      agent: 'Codex',
      branch: 'main',
      source: 'Codex',
      stage: 'Review',
      outcome: 'completed',
      seconds: 15,
      entries: [],
      createdAt: now - 80000,
      repo: 'local/other',
      automation: { trigger: 'manual', id: 'review' },
    },
  ]
  let starts = 0
  await page.route('**/api/start', (route) => {
    starts++
    return route.abort()
  })
  await page.route('**/api/state', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().key ? { revision: 'stub' } : { tasks, library },
    }),
  )
  await page.route('**/api/scheduled', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().after
        ? []
        : [
            {
              ...base,
              title: 'Nightly preflight',
              id: -1,
              createdAt: now,
              prompt: 'Report release risks.',
              automation: {
                trigger: 'schedule',
                id: 'review',
                queuedAt: now,
                due: now - 7200000,
                skipped: 2,
                cadence: 'Hourly',
              },
            },
          ],
    }),
  )
  await page.goto('/')
  await openView(page, 'Automations')
  const history = page.getByRole('region', { name: 'Automation history' })
  await expect(history.locator('.automation-run')).toHaveCount(3)
  await expect(history).toContainText('2 missed')
  await expect(history).toContainText('Needs review')
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 850 })
    await expect(history).toBeVisible()
    expect(await history.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBeTruthy()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/schedules-' + width + '.png' })
  }
  await history.getByLabel('Filter automation runs').click()
  await page.getByRole('option', { name: 'Attention' }).click()
  await expect(history.locator('.automation-run')).toHaveCount(1)
  await expect(history).toContainText('Failed')
  await history.getByLabel('Filter automation runs').click()
  await page.getByRole('option', { name: 'Queued' }).click()
  await history.getByRole('button', { name: 'Review draft for Nightly preflight' }).click()
  await expect(page.getByRole('button', { name: 'Run with Codex' })).toBeEnabled()
  await expect(page.getByRole('tab', { name: 'Simulation' })).toBeDisabled()
  await page.getByText('Preview instructions', { exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('Report release risks.')
  expect(starts).toBe(0)
})
