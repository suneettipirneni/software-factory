import { legacyLibrary } from '../src/workspace/agentProfiles'
import { expect, test, type Page } from '@playwright/test'
import { measureFrames } from './workflow-metrics'
import { initialTasks } from '../src/tasks/data'
import AxeBuilder from '@axe-core/playwright'

test.beforeEach(async ({ page, baseURL }) => {
  page.on('pageerror', (error) => {
    throw error
  })
  page.on('console', (message) => {
    if (message.type() === 'error') throw Error(message.text())
  })
  for (const [key, value] of Object.entries({
    tasks: initialTasks,
    library: legacyLibrary(),
    preferences: ['Factory'],
    projects: [],
  })) {
    const saved = await page.request.post('/api/state', {
      headers: { Origin: new URL(baseURL!).origin, 'X-Factory': '1' },
      data: { key, value },
    })
    expect(saved.ok()).toBeTruthy()
  }
  await page.addInitScript(() => localStorage.setItem('factory.skipWelcome', '1'))
  await page.goto('/')
  await expect(page.locator('.floor.ready')).toBeVisible({ timeout: 15000 })
  await expect(page).toHaveTitle('Factory floor · Software Factory')
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
})
test('floor, inspector, timers, filters and task history stay linked', async ({ page }) => {
  const canvas = page.locator('canvas')
  const queue = page.locator('.floor-labels [data-zone=Queued]')
  await page.getByLabel('Zoom in').click()
  await expect(page.getByText('115%')).toBeVisible()
  await page.getByTitle('Recenter camera').click()
  await expect(page.getByText('100%')).toBeVisible()
  const rect = (await canvas.boundingBox())!
  // Start on bare canvas, away from the projected, clickable station labels.
  // The dispatch bay is near the orbit's horizontal turning point.
  // Its projected marker moves vertically as well as horizontally.
  const initial = (await queue.boundingBox())!
  await page.mouse.move(rect.x + 60, rect.y + 200)
  await page.mouse.down()
  await page.mouse.move(rect.x + 200, rect.y + 200, { steps: 5 })
  await page.mouse.up()
  await expect
    .poll(async () => {
      const point = (await queue.boundingBox())!
      return Math.hypot(point.x - initial.x, point.y - initial.y)
    })
    .toBeGreaterThan(8)
  await page.getByTitle('Recenter camera').click()
  await page.getByTitle('Expand floor').click()
  await expect(page.locator('.floor.fullscreen')).toBeVisible()
  await page.getByRole('button', { name: 'Checks 1' }).click()
  await expect(page.locator('.floor')).toHaveAttribute('data-phase', 'Testing')
  await expect(page.locator('.camera')).toContainText('416%')
  await expect(page.locator('.speech')).toBeVisible()
  await page.getByRole('button', { name: 'Open session', exact: true }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Add rate limiting')
  await page.getByTitle('Pause', { exact: true }).click()
  await expect(page.locator('.activity')).toHaveText('Paused')
  await page.getByTitle('Resume').click()
  await page.getByText('Read src/api/guard.ts').click()
  await expect(page.locator('.tool pre').first()).toContainText('authenticate')
  await page.getByRole('tab', { name: /Changes/ }).click()
  await expect(
    page
      .locator('.changes')
      .getByText(/Retry-After/)
      .first(),
  ).toBeVisible()
  await page.getByLabel('Session actions').click()
  await page.getByText('Mark complete').click()
  await page.getByTitle('History').click()
  await page.getByText('Add rate limiting').click()
  await page.getByText('Reopen for review').click()
  await expect(page.locator('.activity')).toContainText('Ready for review')
  await page.getByTitle('Close session').click()
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByTitle('Filter sessions').click()
  await page.getByRole('menuitem', { name: 'Review', exact: true }).click()
  await expect(page.locator('.row')).toHaveCount(3)
  await page.getByTitle('Sort sessions').click()
  await page.getByText('Newest').click()
  await expect(page.locator('.row').first()).toContainText('Fix navbar')
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox').fill('webhook')
  await page.getByRole('option', { name: /Validate webhook payloads/ }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Validate webhook payloads')
  await expect(page.getByTitle('Repository')).toContainText('All projects')
})
test('create a simulation, send, save and recover', async ({ page }) => {
  await page.getByLabel('New session').click()
  await page.getByRole('tab', { name: 'Simulation' }).click()
  await page.getByPlaceholder('What needs to change?').fill('Create alternate navigation')

  await page.getByText('Start simulation').click()
  await expect(page.locator('.inspector h2')).toContainText('alternate navigation')
  await page.getByLabel('Message', { exact: true }).fill('Keep all keyboard controls')
  await page.getByLabel('Send to simulation').click()
  await expect(page.locator('.log')).toContainText('Keep all keyboard controls')
  await page.reload()
  await page.getByText('Create alternate navigation').click()
  await expect(page.locator('.log')).toContainText('Keep all keyboard controls')
})
async function importTab(page: Page) {
  await page.getByLabel('New session').click()
  await page.getByText('Follow transcript').click()
}
test('mobile log import, reader and privacy', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await importTab(page)
  const input = page.getByLabel('Import snapshot')
  await input.setInputFiles({
    name: 'bad.jsonl',
    mimeType: 'text/plain',
    buffer: Buffer.from('bad'),
  })
  await expect(page.getByRole('alert')).toContainText('No supported')
  const log = [
    { type: 'user', message: { content: 'Build my website' } },
    {
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: '### Results\nAll tests passed' },
          {
            type: 'tool_use',
            name: 'Edit',
            input: { file_path: 'site.ts', old_string: 'old', new_string: 'new' },
          },
        ],
      },
    },
  ]
  await input.setInputFiles({
    name: 'session.jsonl',
    mimeType: 'text/plain',
    buffer: Buffer.from(log.map((e) => JSON.stringify(e)).join('\n')),
  })
  await expect(page.getByRole('heading', { name: 'Results' })).toBeVisible()
  await page.locator('.diff>button').click()
  await expect(page.locator('.diff').getByText('new', { exact: true }).first()).toBeVisible()
  await page.getByTitle('Close session').click()
  await expect(page.locator('.session-row').first()).toContainText('Building')
  await page.reload()
  await expect(page.locator('.session-row')).toHaveCount(6)
  await expect(page.getByText('session', { exact: true })).toHaveCount(0)
})
test('follow a file through appends, pause, catch up and preserve scroll', async ({ page }) => {
  // Substitute only the native picker. Poll real File snapshots in origin-private storage.
  await page.evaluate(() => {
    Object.assign(window, {
      showOpenFilePicker: async () => [
        await (await navigator.storage.getDirectory()).getFileHandle('run.jsonl', { create: true }),
      ],
    })
  })
  async function write(n: number) {
    await page.evaluate(async (n) => {
      const file = await (
        await navigator.storage.getDirectory()
      ).getFileHandle('run.jsonl', { create: true })
      const stream = await file.createWritable()
      const events = Array.from({ length: n }, (_, i) => ({
        type: 'item.completed',
        item: { type: 'agent_message', text: 'Working on step ' + i },
      }))
      await stream.write(
        events.map((e) => JSON.stringify(e)).join('\n') +
          '\n' +
          JSON.stringify({
            type: 'item.completed',
            item: { type: 'command_execution', command: 'pnpm test' },
          }),
      )
      await stream.close()
    }, n)
  }
  await page.getByTitle('Repository').click()
  await page.getByText('Add project').click()
  await page.getByPlaceholder('team/project').fill('team/monitor')
  await page.getByText('Open project').click()
  await expect(page.locator('.row')).toHaveCount(0)
  await write(25)
  await importTab(page)
  await page.getByText('Follow local file').click()
  await expect(page.locator('.inspector .status')).toContainText('Testing')
  await expect(page.getByText('Working on step 24')).toBeInViewport()
  await page.getByTitle('Pause', { exact: true }).click()
  await write(27)
  await page.waitForTimeout(1600)
  await expect(page.getByText('Working on step 26')).toHaveCount(0)
  await page.getByTitle('Resume').click()
  await expect(page.getByText('Working on step 26')).toBeInViewport()
  // Exercise the same wheel event that releases the conversation follow lock.
  await page.locator('.log').hover()
  await page.mouse.wheel(0, -4000)
  await expect(page.getByTitle('Latest')).toBeVisible()
  await write(29)
  await expect(page.getByTitle('Latest')).toBeVisible()
  await expect(page.getByText('Working on step 0', { exact: true })).toBeInViewport()
  await page.getByTitle('Latest').click()
  await expect(page.getByText('Working on step 28')).toBeInViewport()
  await expect(page.locator('.floor')).toContainText('Checks 1')
  await page.evaluate(async () => {
    const handle = await (await navigator.storage.getDirectory()).getFileHandle('run.jsonl')
    const previous = await handle.getFile()
    const writer = await handle.createWritable({ keepExistingData: true })
    await writer.seek(previous.size)
    await writer.write('\n{"type":"turn.completed"}\n')
    await writer.close()
  })
  await expect(page.locator('.floor')).toContainText('Review 1')
  await expect(page.locator('.inspector .status')).toContainText('In review')
  await page.reload()
  expect(
    await (
      await page.request.post('/api/state', {
        headers: { Origin: 'http://127.0.0.1:5194', 'X-Factory': '1' },
        data: {},
      })
    ).text(),
  ).not.toContain('Working on step')
})
test('accessible desktop and narrow layouts', async ({ page }) => {
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 820 })
    if (width === 320) {
      await page.setViewportSize({ width, height: 640 })
      await page.locator('.session-row').first().click()
      await expect(page.getByLabel('Message', { exact: true })).toBeInViewport({ ratio: 1 })
      await page.getByTitle('Close session').click()
    }
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    expect.soft(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
})
test('second environment preserves selection and supports motion and transcript search', async ({
  page,
}) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 1100, height: 720 })
  await page.getByTitle('Settings').click()
  await page.getByRole('dialog').getByLabel('3D environment', { exact: true }).click()
  await page.getByRole('option', { name: 'Kitchen' }).click()
  await page.getByRole('switch', { name: 'Animate factory floor' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.floor.ready')).toBeVisible({ timeout: 15000 })
  const canvas = page.locator('canvas')
  const a = await canvas.screenshot({ timeout: 20000 })
  await page.waitForTimeout(300)
  expect((await canvas.screenshot({ timeout: 20000 })).equals(a)).toBe(false)
  // Once we have two distinct frames, release the software renderer for transcript search.
  await page.getByTitle('Pause scene', { exact: true }).click({ timeout: 20000 })
  await expect(page.getByTitle('Animate scene', { exact: true })).toBeVisible()
  await page.locator('.session-row').first().click()
  await expect(page.locator('.inspector h2')).toHaveText('Implement OAuth login')
  await page.getByLabel('Session actions').click()
  await page.getByText('Find in transcript').click()
  await page.getByRole('searchbox').fill('SocialLogin')
  await expect(page.locator('.inspector .diff')).toHaveCount(1)
  await expect(page.locator('.inspector .diff')).toContainText('src/app/login/page.tsx')
  await page.getByTitle('Close search').click()
  await expect(page.locator('.inspector .diff').first()).toContainText('src/lib/auth.ts')
})
test('Codex-only local runner streams through AI SDK, resumes and stops', async ({ page }) => {
  await page.getByTitle('Settings', { exact: true }).click()
  await page.getByText('Runner & diagnostics', { exact: true }).click()
  await expect(page.getByText(/codex-cli test-fixture/)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('New session').click()
  await page.getByLabel('Session title').fill('Test run')
  const stopFrames = await measureFrames(page)
  const [launch] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/start') && r.request().method() === 'POST'),
    page.getByText('Run with Codex').click(),
  ])
  expect(launch.status(), 'Codex session admission').toBe(200)
  await expect(page.locator('.inspector h2')).toHaveText('Test run')
  await expect(page.locator('.inspector .tool')).toContainText('pnpm test')
  await expect(page.locator('.log [data-streamdown=strong]')).toHaveText('Factory')
  await expect(page.locator('.log')).toContainText('Factory ready')
  await expect(page.locator('.floor canvas')).toHaveAttribute('data-worker', /^Review:/)
  const timings = await stopFrames()
  expect(timings.phase).toBe('sampled')
  await test.info().attach('Visible frame intervals', {
    body: JSON.stringify(timings),
    contentType: 'application/json',
  })
  await page.getByLabel('Message', { exact: true }).fill('Check again')
  await page.getByLabel('Send to Codex').click()
  await expect(page.locator('.log')).toContainText('Factory resumed')
  await page.getByLabel('Message', { exact: true }).fill('Hold this run')
  await page.getByLabel('Send to Codex').click()
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.locator('.log')).toContainText('Codex run stopped')
})
test('Streamdown animates incoming words only', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByText('Update pricing page').click()
  await expect(page.getByRole('heading', { name: 'Plan' })).toBeVisible()
  await expect(page.locator('[data-sd-animate]')).toHaveCount(0)
  await page.getByLabel('Message', { exact: true }).fill('Check this')
  await page.getByLabel('Send to simulation').click()
  await expect(page.locator('[data-sd-animate]').first()).toBeVisible()
  await expect(page.locator('[data-sd-animate]')).toHaveCount(0)
})
test('board, checks, evidence, approvals and insights', async ({ page }) => {
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByLabel('Board view').click()
  await page
    .locator('.board')
    .getByText(/Fix navbar/)
    .click()
  await page.getByRole('tab', { name: 'Review' }).click()
  await page.getByLabel('Acceptance check', { exact: true }).fill('Verify narrow layouts')
  await page.getByLabel('Add check').click()
  await page.getByText('Verify narrow layouts').click()
  await page.getByLabel('Evidence', { exact: true }).fill('320px passed')
  await page.getByText('Approve delivery').click()
  await page.getByTitle('History').click()
  await page.getByText('Fix navbar overflow').click()
  await page.getByRole('tab', { name: 'Review' }).click()
  const details = page.getByRole('complementary', { name: 'Session details' })
  await expect(details.getByText('Approved', { exact: true })).toBeVisible()
  const review = details.getByRole('tabpanel', { name: 'Review' })
  await expect(review.getByRole('checkbox', { name: 'Verify narrow layouts' })).toBeChecked()
  await review.getByRole('button', { name: 'View saved evidence' }).click()
  await expect(review.getByText('320px passed', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTitle('Insights').click()
  await expect(page.locator('[data-slot=chart]')).toBeVisible()
})
test('library, context preview and recurring playbooks', async ({ page }) => {
  await page.getByTitle('Knowledge').click()
  await page.getByText('New reference').click()
  await page.getByLabel('Name', { exact: true }).fill('Project tooling')
  await page.getByLabel('Reference text').fill('Use pnpm test')
  await page.getByText('Save reference').click()
  await page.getByText('Use in session').first().click()
  await page.getByText('Preview instructions').click()
  await expect(page.getByText(/Use pnpm test/).last()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTitle('Repository').click()
  await page.getByRole('menuitem', { name: 'acme/web' }).click()
  await page.getByTitle('Automations').click()
  await page.getByRole('switch').click()
  await expect(page.getByText(/^Next /)).toBeVisible()
  await page.getByText('Run now').click()
  await expect(page.getByLabel('Codex agent')).toContainText('Reviewer')
  await expect(page.getByLabel('Playbook', { exact: true })).toContainText('Release readiness')
})

test('mobile navigation, agent creation, playbooks and safe run defaults', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 690 })
  await page.getByLabel('Open navigation').click()
  await page.getByRole('menuitem', { name: 'Agents' }).click()
  await page.getByRole('button', { name: 'New agent' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Designer')
  await page.getByLabel('Instructions', { exact: true }).fill('Check layout and typography.')
  await page.getByRole('button', { name: 'Save agent' }).click()
  await page.getByRole('button', { name: 'Start session' }).first().click()
  await expect(page.getByLabel('Codex agent')).toContainText('Designer')
  await expect(page.getByLabel('Access', { exact: true })).toContainText('Read only')
  const dialog = page.getByRole('dialog')
  expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await page.keyboard.press('Escape')
  await page.getByLabel('Open navigation').click()
  await page.getByRole('menuitem', { name: 'Playbooks' }).click()
  await page.getByRole('button', { name: 'Start session' }).first().click()
  await expect(page.getByLabel('Codex agent')).toContainText('Reviewer')
})
test('runner rejects cross-origin requests and arbitrary thread IDs', async ({ request }) => {
  const valid = { 'X-Factory': '1', Origin: 'http://127.0.0.1:5194' }
  const foreign = await request.post('/api/info', {
    data: {},
    headers: { ...valid, Origin: 'https://example.com' },
  })
  expect(foreign.status()).toBe(403)
  const unknown = await request.post('/api/start', {
    data: { id: 'unknown', prompt: 'Test' },
    headers: valid,
  })
  expect(unknown.status()).toBe(400)
})

test('report preview, selection and parallel dispatch with a write lock', async ({
  page,
  request,
}) => {
  await page.getByTitle('Reports', { exact: true }).click()
  await page.getByLabel('Report title').fill('Milestone')
  await page
    .getByLabel('Report body')
    .fill(
      'Verify on desktop\n## Layout\nCheck the sidebar\n## Keyboard\nTab order\n## Skip\nIgnore',
    )
  await page.getByRole('tab', { name: 'Preview' }).click()
  await expect(page.getByRole('heading', { name: 'Layout' })).toBeVisible()
  await page.getByText('Create tasks from report').click()
  await page.getByLabel('Task 1', { exact: true }).fill('Hold this run')
  await page.getByLabel('Include task 3').click()
  await page.getByText('Queue 2 tasks').click()
  for (const name of ['Hold this run', 'Keyboard']) await page.getByLabel('Select ' + name).click()
  await page.getByText('Run selected · 2').click()
  await page.getByText('Start 2 read-only sessions').click()
  await expect(page.locator('.inspector')).toBeVisible()
  const headers = { Origin: 'http://127.0.0.1:5194', 'X-Factory': '1' }
  const conflict = await request.post('/api/start', {
    headers,
    data: { access: 'workspace-write', effort: 'low', prompt: 'should be rejected' },
  })
  expect((await conflict.json()).error).toContain('busy')
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByText('Hold this run', { exact: true }).click()
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.locator('.log')).toContainText('stopped')
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByText('Keyboard', { exact: true }).click()
  await expect(page.locator('.log')).toContainText('Factory ready')
  await page.reload()
  await page.getByTitle('Reports', { exact: true }).click()
  await expect(page.getByLabel('Report title')).toHaveValue('Milestone')
})
test('triage, linked feedback, project knowledge and map', async ({ page }) => {
  await page.getByLabel('Next review').click()
  await expect(page.locator('.focus-card')).toContainText('Validate webhook')
  await page.getByTitle('Snooze').click()
  await page.getByText('15 minutes').click()
  await expect(page.locator('.focus-card')).toContainText('Fix navbar')
  await page.getByTitle('Map', { exact: true }).click()
  await page.getByText('Fix navbar overflow').click()
  await page.getByLabel('Session actions').click()
  await page.getByText('Log friction').click()
  await page
    .getByLabel('Friction', { exact: true })
    .filter({ visible: true })
    .last()
    .fill('Check compact screens')
  await page.getByText('Log friction').click()
  await page.getByText('Queue fix').click()
  await page.getByText('Save to knowledge').click()
  await page.getByText('Resolve', { exact: true }).click()
  await page.getByRole('tab', { name: 'Resolved' }).click()
  await expect(page.getByText('Check compact screens')).toBeVisible()
  await page.reload()
  await page.getByTitle('Repository').click()
  await page.getByRole('menuitem', { name: 'acme/web' }).click()
  await page.getByTitle('Knowledge', { exact: true }).click()
  await page.getByText('Use in session').first().click()
  await page.getByText('Preview instructions').click()
  await expect(page.getByText(/Check compact screens/).last()).toBeVisible()
})
test('trace navigation, Pierre file changes, feedback draft and keyboard find', async ({
  page,
}) => {
  await page.locator('.session-row').first().click()
  await page.getByTitle('Expand session').click()
  await page.getByText('Ran 2 steps').click()
  await expect(page.locator('.tool')).toHaveCount(0)
  await page.getByText('Ran 2 steps').click()
  await page.getByRole('tab', { name: /Changes/ }).click()
  await page.locator('.change-tree').getByText('page.tsx', { exact: true }).first().click()
  await expect(page.locator('.change-reader header')).toContainText('src/app/login/page.tsx')
  await page.getByTitle('Split diff').click()
  await page.getByTitle('Show raw patch').click()
  await expect(page.locator('.change-reader pre')).toContainText('SocialLogin')
  await page.keyboard.press('Control+f')
  await page.getByLabel('Find in transcript').fill('package.json')
  await expect(page.locator('.output pre')).toContainText('dependencies')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Quote in reply' }).last().click()
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(/^> /)
  await page.getByTitle('Close session').click()
  await page.locator('.session-row').first().click()
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(/^> /)
})

test('specialists converse across pages and link the sender in their transcripts', async ({
  page,
}) => {
  await page.getByTitle('Team', { exact: true }).click()
  await page.getByLabel('Team message').fill('Agree on a release check')
  await page.getByText('Start discussion').click()
  await page.getByLabel('Turn limit').click()
  await page.getByRole('option', { name: '2', exact: true }).click()
  await page.getByText('Run 2 read-only turns').click()
  await page.getByLabel('Team message').fill('Focus on accessibility')
  await page.getByRole('button', { name: 'Guide Reviewer', exact: true }).click()
  await page.getByTitle('Sessions', { exact: true }).click()
  await expect(page.getByText(/Reviewer · Agree/)).toBeVisible({ timeout: 15000 })
  await page.getByTitle('Team', { exact: true }).click()
  await expect(page.getByText(/Discussion finished after 2 turns/)).toBeVisible({ timeout: 15000 })
  await page
    .locator('.team-message')
    .filter({ hasText: 'Reviewer' })
    .getByText(/Open SF-/)
    .last()
    .click()
  await expect(page.locator('.handoff')).toContainText('Handed off by Builder')
  await page.getByText('Full prompt').click()
  await expect(page.locator('.log')).toContainText('Focus on accessibility')
  await page.locator('.handoff button').click()
  await expect(page.locator('.handoff')).toContainText('Handed off by You')
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(
    page.getByRole('paragraph').filter({ hasText: /^Agree on a release check$/ }),
  ).toBeVisible()
})
test('resize the workspace, focus a session, dock it and preserve review context', async ({
  page,
}) => {
  await page.locator('.session-row').first().click()
  await expect(page.locator('.inspector')).toBeVisible()
  const grip = page.locator('.split-grip')
  const left = (await grip.boundingBox())!
  await page.mouse.move(left.x, left.y + 200)
  await page.mouse.down()
  await page.mouse.move(left.x - 130, left.y + 200, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await grip.boundingBox())!.x).toBeLessThan(left.x - 70)
  await page.getByTitle('Expand session').click()
  await expect
    .poll(async () => (await page.locator('.inspector').boundingBox())!.width)
    .toBeGreaterThan(1250)
  await page.getByTitle('Dock session').click()
  await expect.poll(async () => (await grip.boundingBox())!.x).toBeLessThan(left.x - 70)
  await page.getByRole('tab', { name: 'Review' }).click()
  await page.getByText('Attach output').click()
  await page.locator('.evidence-list button').first().click()
  await expect(page.getByLabel('Evidence', { exact: true })).toHaveValue(/Read/)
})
test('profile test prompt, insights filters and delivery details', async ({ page }) => {
  await page.getByTitle('Agents', { exact: true }).click()
  await page.getByText('Inspect', { exact: true }).first().click()
  await page.getByRole('tab', { name: 'Test prompt' }).click()
  await page.getByLabel('Example session title').fill('Review dark mode')
  await page.getByText('Open as draft').click()
  await expect(page.getByLabel('Session title', { exact: true })).toHaveValue('Review dark mode')
  await page.keyboard.press('Escape')
  await page.getByTitle('Insights', { exact: true }).click()
  await page.getByRole('button', { name: 'Reviewer', exact: true }).click()
  await page.getByLabel('Filter stage').click()
  await page.getByRole('option', { name: 'Review', exact: true }).click()
  await page.getByText(/SF-144/).click()
  await expect(page.locator('.delivery')).toBeVisible()
})
test('goal revisions create independent sessions and a reviewable audit trail', async ({
  page,
}) => {
  await page.getByTitle('Goals', { exact: true }).click()
  await page.getByText('New goal', { exact: true }).click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByLabel('Goal title').fill('Verify round trip')
  await page.getByLabel('Desired result').fill('Verify loading')
  await page.getByLabel('Success criteria').fill('Loads a transcript')
  await page.getByText('Start goal').click()
  await expect(page.getByText(/Reviewer accepted the evidence/)).toBeVisible({ timeout: 15000 })
  await expect(
    page.getByText('7 turns complete · 1/1 Tester checks', { exact: true }),
  ).toBeVisible()
  await page
    .getByText(/Inspect SF-/)
    .first()
    .click()
  await expect(page.locator('.handoff')).toContainText('Tester')
  await page.getByTitle('Team', { exact: true }).click()
  await page.locator('aside').getByText('goals', { exact: true }).click()
  await expect(page.locator('.team-message')).toHaveCount(7)
  await page.getByTitle('Goals', { exact: true }).click()
  await page.getByRole('button', { name: 'Review delivery', exact: true }).click()
  await expect(page.locator('.delivery')).toBeVisible()
  await page.locator('.delivery').getByText('Loads a transcript', { exact: true }).click()
  await page.getByLabel('Evidence', { exact: true }).fill('Verified in the second cycle.')
  await page.getByText('Approve delivery').click()
  await expect(page.getByText('Operator decision · Approved')).toBeVisible()
  await page.getByTitle('Review inbox').click()
  await expect(page.getByText(/Verify round trip/)).toHaveCount(0)
})

test('save a scoped session view, bulk pin matches, restore after reload and export metadata', async ({
  page,
}) => {
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByTitle('Filter by source').click()
  await page.getByRole('menuitem', { name: 'Demo' }).click()
  await page.getByTitle('Filter sessions').click()
  await page.getByRole('menuitem', { name: 'Review', exact: true }).click()
  await page.getByTitle('Saved views').click()
  await page.getByText('Save current view').click()
  await page.getByLabel('View name').fill('Awaiting review')
  await page.getByText('Save view', { exact: true }).click()
  await page.getByLabel('Select all visible sessions').click()
  await expect(page.getByText('2 selected')).toBeVisible()
  await page.getByText('Pin selected').click()
  await page.reload()
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByTitle('Saved views').click()
  await page.getByRole('menuitem', { name: 'Awaiting review' }).click()
  await expect(page.locator('.row')).toHaveCount(2)
  await page.getByLabel('Select all visible sessions').click()
  await expect(page.getByText('Unpin selected')).toBeVisible()
  const event = page.waitForEvent('download')
  await page.getByText('Export metadata').click()
  const file = await event
  const data = JSON.parse(
    await (await import('node:fs/promises')).readFile(await file.path(), 'utf8'),
  )
  expect(data).toHaveLength(2)
  expect(data[0]).not.toHaveProperty('entries')
  await page.getByTitle('Team', { exact: true }).click()
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Search sessions and pages…').fill('Awaiting review')
  await page.getByRole('option', { name: /Awaiting review/ }).click()
  await expect(page.locator('.row')).toHaveCount(2)
})

test('queue a configured prompt and restore references without starting Codex', async ({
  page,
}) => {
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Queued release')
  await page.getByLabel('Instructions', { exact: true }).fill('Check the changelog')
  await page.getByLabel('Playbook', { exact: true }).click()
  await page.getByRole('option', { name: 'Release readiness' }).click()
  await page.getByText('Review standards', { exact: true }).click()
  await page.getByText('Add to queue').click()
  await expect(page.getByText('Review and launch')).toBeVisible()
  await page.reload()
  await page.locator('.session-row').filter({ hasText: 'Queued release' }).click()
  await page.getByText('Review and launch').click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue('Check the changelog')
  await expect(page.getByLabel('Codex agent')).toContainText('Reviewer')
  await expect(page.getByLabel('Access', { exact: true })).toContainText('Read only')
  await expect(page.getByRole('checkbox', { name: 'Review standards' })).toBeChecked()
})

test('patch comments become review requests and editable follow-up drafts', async ({ page }) => {
  const open = async () => page.locator('.session-row').filter({ hasText: 'Fix navbar' }).click()
  await open()
  await page.getByRole('tab', { name: /Changes/ }).click()
  await page.getByRole('button', { name: 'Comment', exact: true }).first().click()
  await page.getByRole('textbox', { name: 'Review comment' }).fill('Cover the narrow layout')
  await page.getByText('Save comment').click()
  await expect(page.locator('.patch-note')).toContainText('Cover the narrow layout')
  await page.locator('.patch-note').getByText('Reply', { exact: true }).click()
  await page.getByLabel('Thread reply').fill('Check 320px and 390px')
  await page.getByText('Post reply').click()
  await expect(page.locator('.thread-reply')).toContainText('Check 320px and 390px')
  await page.reload()
  await open()
  await page.getByRole('tab', { name: 'Review', exact: true }).click()
  await expect(page.getByText('Resolve open comments to approve.')).toBeVisible()
  await page.getByText('Request changes').click()
  await page.getByText('Continue in transcript').click()
  await page.getByText('Use notes').click()
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
    /Cover the narrow layout[\s\S]*320px/,
  )
  await page.getByRole('tab', { name: 'Review', exact: true }).click()
  await page.getByText('Resolve', { exact: true }).click()
  await page.getByRole('button', { name: '1 resolved' }).click()
  await expect(page.getByText('Reopen', { exact: true })).toBeVisible()
})

test('channel drafts stay scoped and decisions link back to the original message', async ({
  page,
}) => {
  await page.getByTitle('Repository').click()
  await page.getByRole('menuitem', { name: 'acme/web' }).click()
  await page.getByTitle('Team', { exact: true }).click()
  const input = page.getByLabel('Team message')
  await input.fill('Keep redirects inside the application')
  await page.getByRole('button', { name: 'engineering' }).click()
  await expect(input).toHaveText('')
  await input.fill('Engineering only')
  await page.getByRole('button', { name: /general/ }).click()
  await expect(input).toHaveText('Keep redirects inside the application')
  await page.getByText('Post', { exact: true }).click()
  await page
    .locator('.team-message')
    .filter({ hasText: 'Keep redirects inside' })
    .getByTitle('Create acceptance check')
    .click()
  await page.getByLabel('Check description').fill('Verify the redirect allowlist')
  await page.getByText('Add to review').click()
  await expect(page.locator('.check-row')).toContainText(['Verify the redirect allowlist'])
  await page.getByTitle('View team message').click()
  await expect(page.getByRole('dialog')).toContainText('Keep redirects inside the application')
})

test('reports preserve unsaved work and download a template without dispatch', async ({ page }) => {
  await page.getByTitle('Reports', { exact: true }).click()
  await page.getByText('New report', { exact: true }).click()
  await page.getByRole('button', { name: /Bug investigation/ }).click()
  await expect(page.getByLabel('Report body')).toHaveValue(/## Reproduce the failure/)
  await page.getByTitle('Activity', { exact: true }).click()
  await page.getByTitle('Reports', { exact: true }).click()
  await expect(page.getByLabel('Report title')).toHaveValue('Bug investigation')
  const download = page.waitForEvent('download')
  await page.getByTitle('Export Markdown').click()
  expect((await download).suggestedFilename()).toBe('Bug-investigation.md')
  await page.getByText('New report', { exact: true }).click()
  await page.getByText('Discard changes').click()
  await expect(page.getByLabel('Report body')).toHaveValue('')
})

test('filtered GitHub pull requests never inherit another patch', async ({ page }) => {
  await page.route('**/api/github', (route) => {
    const { pull } = route.request().postDataJSON()
    return route.fulfill({
      json: pull
        ? {
            patch:
              'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-test\n+private-to-first',
          }
        : {
            repo: 'test/sample',
            unavailable: [],
            runs: [],
            issues: [],
            pulls: ['Alpha', 'Beta'].map((title, i) => ({
              number: i + 1,
              title,
              body: title + ' body',
              url: 'https://github.com/test/sample/pull/' + (i + 1),
              labels: [],
            })),
          },
    })
  })
  await page.getByTitle('GitHub', { exact: true }).click()
  await page.getByText('Connect', { exact: true }).click()
  await page.getByText('View patch').click()
  await expect(page.locator('.gh-diff')).toBeVisible()
  await page.getByLabel('Search GitHub').fill('Beta')
  await expect(page.locator('.gh-diff')).toHaveCount(0)
  await page.getByText('Draft Codex review').click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(/Beta body/)
  await expect(page.getByLabel('Instructions', { exact: true })).not.toHaveValue(/private-to-first/)
})

test('an empty project can prepare a draft before starting a session', async ({ page }) => {
  // A goal can repopulate the workspace even when session history is empty.
  await page.getByTitle('Repository').click()
  await page.getByRole('menuitem', { name: 'Add project' }).click()
  await page.getByLabel('Project name').fill('fresh/empty')
  await page.getByRole('button', { name: 'Open project' }).click()
  await page
    .getByLabel('What should Codex work on?')
    .fill('Inspect the project\nCheck the launch instructions')
  await page.getByText('Prepare draft', { exact: true }).click()
  await expect(page.getByLabel('Session title')).toHaveValue('Inspect the project')
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(
    'Check the launch instructions',
  )
  await expect(page.getByLabel('Access', { exact: true })).toContainText('Read only')
})

test('Team channels leave the workspace navigation accessible on phones and tablets', async ({
  page,
}) => {
  await page.getByTitle('Team', { exact: true }).click()
  await expect(page.locator('.team-page aside')).toBeVisible()
  for (const width of [390, 820]) {
    await page.setViewportSize({ width, height: 844 })
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const app = document.querySelector('.topbar')!.getBoundingClientRect()
          const channels = document.querySelector('.team-page aside')!.getBoundingClientRect()
          return (
            channels.top >= app.bottom && document.documentElement.scrollWidth === window.innerWidth
          )
        }),
      )
      .toBe(true)
  }
})

test('delivery links reject cycles and hold both launch paths until operator approval', async ({
  page,
}) => {
  const queue = async () => {
    await page.getByTitle('Reports', { exact: true }).click()
    await page.getByRole('tab', { name: 'Queue', exact: true }).click()
  }
  await page.getByTitle('Reports', { exact: true }).click()
  await page.getByText('New report', { exact: true }).click()
  await page.getByLabel('Report title').fill('Dependency demo')
  await page
    .getByLabel('Report body')
    .fill('## Baseline\nMeasure performance\n## Compare\nCheck regressions')
  await page.getByText('Create tasks from report').click()
  await page.getByText('Run in order').click()
  await page.getByTitle('Dependencies for Baseline').click()
  await page.getByRole('menuitemcheckbox', { name: /Compare/ }).click()
  await expect(page.getByText(/Circular dependency/)).toBeVisible()
  await page.getByText('Run in order').click()
  await page.getByText('Queue 2 tasks').click()
  await expect(page.getByLabel('Select Compare')).toBeDisabled()
  await page.reload()
  await queue()
  await page.getByText('Compare', { exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Waiting for approval', exact: true }),
  ).toBeDisabled()
  await page.getByTitle('Close session').click()
  await page.getByLabel('Select Baseline').click()
  await page.getByText('Run selected · 1').click()
  await page.getByText('Start 1 read-only sessions').click()
  await expect(page.locator('.inspector .status')).toHaveText(/In review/)
  await page.getByRole('tab', { name: 'Review', exact: true }).click()
  await page.getByLabel('Acceptance check', { exact: true }).fill('Benchmark verified')
  await page.getByLabel('Add check', { exact: true }).click()
  await page.getByText('Benchmark verified').click()
  await page.getByLabel('Evidence', { exact: true }).fill('Baseline is 34ms')
  await page.getByText('Approve delivery').click()
  await expect(page.getByLabel('Select Compare')).toBeEnabled()
  await page.getByLabel('Select Compare').click()
  await page.getByText('Run selected · 1').click()
  await expect(page.getByRole('dialog')).toContainText('Baseline is 34ms')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Approved SF-.*Baseline/ }).click()
  await page.getByText('Reopen for review').click()
  await page.getByTitle('Close session').click()
  await expect(page.getByLabel('Select Compare')).toBeDisabled()
})

test('knowledge comparison and restoration retain the earlier revision after reload', async ({
  page,
}) => {
  await page.getByTitle('Knowledge', { exact: true }).click()
  await page.getByText('New reference', { exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill('Review coverage')
  await page.getByLabel('Reference text').fill('Verify queue')
  await page.getByText('Save reference').click()
  await page.getByTitle('Manage Review coverage').click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Reference text').fill('Verify delivery')
  await page.getByText('Save reference').click()
  const history = page.getByRole('button', { name: 'Version history for Review coverage' })
  await history.click()
  await expect(page.getByRole('dialog')).toContainText('Current · Version 2')
  await page.getByLabel('Split comparison').click()
  await page.getByText('Restore version 1').click()
  await expect(page.getByRole('dialog')).toContainText('Current · Version 3')
  await page.reload()
  await page.getByTitle('Knowledge', { exact: true }).click()
  await expect(page.getByText('Verify queue', { exact: true })).toBeVisible()
  await history.click()
  await expect(page.getByLabel('After version')).toContainText('Version 3')
  await page.getByLabel('Before version').click()
  await expect(page.getByRole('option', { name: 'Version 2' })).toBeVisible()
})

test('agent desk prepares the selected specialist without sending', async ({ page }) => {
  await page.getByTitle('Assign or inspect Reviewer').click()
  await page.getByText('Assign to Reviewer', { exact: true }).click()
  await expect(page.getByLabel('Codex agent')).toContainText('Reviewer')
  await expect(page.getByLabel('Access', { exact: true })).toContainText('Read only')
})
test('working tree scopes the review draft to the selected file and index', async ({ page }) => {
  await page.route('**/api/tree', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().id
        ? { patch: '--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-hello\n+world' }
        : {
            repository: true,
            branch: 'main',
            omitted: 0,
            files: [
              { scope: 'staged', path: 'a.ts', id: '1', status: 'Modified' },
              { scope: 'unstaged', path: 'b.ts', id: '2', status: 'Modified' },
            ],
          },
    }),
  )
  await page.getByTitle('Working tree', { exact: true }).click()
  await page.getByRole('button', { name: 'Mark reviewed' }).click()
  await expect(page.getByRole('button', { name: 'Reviewed', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: /Next unread/ }).click()
  await expect(page.getByRole('button', { name: 'Mark reviewed' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await page.getByLabel('Select staged a.ts').click()
  await page.getByRole('button', { name: /Draft review/ }).click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(/a\.ts/)
  await expect(page.getByLabel('Instructions', { exact: true })).not.toHaveValue(/b\.ts/)
})

test('compare two filtered sessions and jump straight to command evidence', async ({ page }) => {
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByTitle('Filter by source').click()
  await page.getByRole('menuitem', { name: 'Demo' }).click()
  await page
    .getByRole('group', { name: 'Quick filters' })
    .getByRole('button', { name: /Review/ })
    .click()
  await expect(page.locator('.row')).toHaveCount(2)
  await page.getByLabel('Select all visible sessions').click()
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Compare sessions' })
  await expect(dialog.getByText('Latest reply')).toHaveCount(2)
  await dialog.getByRole('tab', { name: 'Files' }).click()
  await expect(dialog.getByRole('tabpanel').locator('section')).toHaveCount(2)
  await dialog.getByRole('tab', { name: 'Steps' }).click()
  await dialog.getByRole('button', { name: /SF-/ }).first().click()
  await expect(page.getByRole('tabpanel', { name: 'Commands' })).toBeVisible()
  await page.getByTitle('Review inbox').click()
  await page.locator('.row').first().click()
  await expect(page.getByRole('tabpanel', { name: 'Review' })).toBeVisible()
})

test('queue a replacement without spending a turn or reusing old approval evidence', async ({
  page,
}) => {
  const task = {
    id: 850,
    title: 'Build release',
    repo: 'local/software-factory',
    branch: 'main',
    profile: 'Builder',
    report: 'release',
    stage: 'Review',
    outcome: 'failed',
    source: 'Codex',
    seconds: 3,
    agent: 'Codex',
    instructions: 'Build locally',
    entries: [{ kind: 'user', text: 'Build locally' }],
    acceptance: [{ text: 'Check version', done: true }],
    evidence: 'Obsolete',
  }
  const child = {
    id: 851,
    title: 'Verify build',
    repo: task.repo,
    branch: 'main',
    agent: 'Codex',
    report: 'release',
    stage: 'Queued',
    source: 'Local',
    seconds: 0,
    paused: true,
    requires: [850],
    entries: [{ kind: 'user', text: 'Verify the release' }],
  }
  const result = await page.request.post('/api/state', {
    headers: { Origin: 'http://127.0.0.1:5194', 'X-Factory': '1' },
    data: { key: 'tasks', value: [task, child] },
  })
  expect(result.ok()).toBeTruthy()
  await page.reload()
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.locator('.row').filter({ hasText: 'Build release' }).click()
  await page.getByRole('button', { name: 'Queue replacement', exact: true }).click()
  await page.getByRole('dialog').getByText('Queue replacement', { exact: true }).click()
  await expect(page.getByText('Previous attempt · SF-850')).toBeVisible()
  await expect(page.locator('.inspector .status')).toHaveText('Queued')
  await page.getByRole('tab', { name: 'Review', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Check version' })).not.toBeChecked()
  await expect(page.getByLabel('Evidence', { exact: true })).toHaveValue('')
  await page.reload()
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.locator('.row').filter({ hasText: 'Verify build' }).click()
  await expect(
    page.locator('.inspector').getByRole('button', { name: /Waiting for SF-852/ }),
  ).toBeVisible()
  await expect(page.getByText('Waiting for approval', { exact: true })).toBeDisabled()
  await page
    .locator('.inspector')
    .getByRole('button', { name: /Waiting for SF-852/ })
    .click()
  await page.getByText('Review and launch', { exact: true }).click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue('Build locally')
  await page.getByText('Run with Codex').click()
  await expect(page.locator('.inspector .status')).toHaveText('In review')
  await page.getByRole('tab', { name: 'Review', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Check version' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Check version' })).not.toBeChecked()
  await expect(page.getByText('Approve delivery')).toBeDisabled()
})
