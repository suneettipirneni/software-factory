import { expect, type Page } from '@playwright/test'
import { test } from './fixtures/workspace'
import { initialTasks } from '../src/tasks/data'
const go = (page: Page, name: string) => page.getByTitle(name, { exact: true }).click()
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
test.beforeEach(async ({ page, baseURL }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  page.on('console', (m) => {
    if (m.type() === 'error') throw Error(m.text())
  })
  const response = await page.request.post('/api/state', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: { key: 'tasks', value: initialTasks },
  })
  expect(response.ok()).toBeTruthy()
  await page.addInitScript(() => localStorage.setItem('factory.skipWelcome', '1'))
  await page.goto('/')
  await go(page, 'Toggle navigation labels')
  await go(page, 'Factory floor')
  await expect(page.locator('.floor.ready')).toBeVisible({ timeout: 18000 })
})

test('workspace controls reorder and hide floor widgets after reload', async ({ page }) => {
  await button(page, 'Customize workspace').click()
  await button(page, 'Move Sessions up').click()
  await page.getByLabel('Show agent desk').click()
  await button(page, 'Done').click()
  await page.reload()
  await go(page, 'Factory floor')
  await expect(page.locator('.overview>section').first()).toContainText('Sessions')
  await expect(page.locator('.crew-bar')).toHaveCount(0)
  await button(page, 'Customize workspace').click()
  await button(page, 'Restore defaults').click()
  await button(page, 'Done').click()
  await expect(page.locator('.crew-bar')).toBeVisible()
})
test('organize sessions and branch a completed reply into a new linked draft', async ({ page }) => {
  await go(page, 'Sessions')
  await go(page, 'Actions for SF-144')
  await page.getByText('Rename or move').click()
  await page.getByLabel('Folder', { exact: true }).fill('Rollout')
  await button(page, 'Save organization').click()
  await page.reload()
  await go(page, 'Sessions')
  await go(page, 'Filter by folder')
  await page.getByRole('menuitem', { name: 'Rollout' }).click()
  await expect(page.locator('.row')).toHaveCount(1)
  await go(page, 'Actions for SF-144')
  await page.getByText('Branch from result').click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(/SF-144/)
  await button(page, 'Add to queue').click()
  await expect(page.getByText('Branched from SF-144')).toBeVisible()
  await go(page, 'Map')
  await page.getByRole('tab', { name: 'Linked' }).click()
  await expect(page.getByText('Branch of SF-144')).toBeVisible()
})
test('review reminder removes an item from Up next without closing the session', async ({
  page,
}) => {
  await go(page, 'Needs review')
  const next = await page.locator('.next-decision h3').innerText()
  await button(page, 'Remind in 1h').click()
  await expect(page.locator('.next-decision h3')).not.toHaveText(next)
  await expect(page.locator('.row').filter({ hasText: next })).toContainText('Snoozed')
})
test('inspect the same saved command in Activity and Commands and prepare a reproducer', async ({
  page,
}) => {
  await go(page, 'Commands')
  await button(page, 'Pause feed').click()
  await expect(page.getByText(/jobs continue/)).toBeVisible()
  await page.locator('.event-line').first().click()
  await button(page, 'Save event').click()
  await page.reload()
  await go(page, 'Activity')
  await button(page, 'Saved').click()
  await expect(page.locator('.event-line')).toHaveCount(1)
  await page.locator('.event-line').click()
  await button(page, 'Investigate').click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(
    /Investigate this command/,
  )
  await expect(page.getByLabel('Codex agent')).toContainText('Tester')
})
test('review a previous report revision without overwriting the current draft', async ({
  page,
}) => {
  await go(page, 'Reports')
  await button(page, 'New report').click()
  await page.getByLabel('Report title').fill('Deployment notes')
  await page.getByLabel('Report body').fill('First pass')
  await button(page, 'Save report').click()
  await page.getByLabel('Report body').fill('Second pass')
  await button(page, 'Save report').click()
  await page.reload()
  await go(page, 'Reports')
  await page.getByText('Earlier versions · 1').click()
  await button(page, 'Restore to editor').click()
  await expect(page.getByLabel('Report body')).toHaveValue('First pass')
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible()
})
test('handoff a team message and prepare an open-ended verification goal', async ({ page }) => {
  await go(page, 'Team')
  await page.getByLabel('Team message').fill('Investigate cold startup')
  await button(page, 'Post').click()
  await page
    .locator('.team-message')
    .filter({ hasText: 'Investigate cold startup' })
    .last()
    .getByTitle('Delegate with thread context')
    .click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(
    /Investigate cold startup/,
  )
  await page.keyboard.press('Escape')
  await go(page, 'Goals')
  await button(page, 'Performance investigation').click()
  await expect(page.getByLabel('Success criteria')).toHaveValue(/output parity/)
  const dialog = page.getByRole('dialog')
  await page.getByRole('button', { name: 'Delivery options' }).click()
  const edits = dialog.getByRole('switch', { name: 'Allow Builder to edit this workspace' })
  await expect(edits).not.toBeChecked()
  await expect(dialog.getByText(/Read only · No maximum/)).toBeVisible()
})
test('CI failures are scoped to the selected pull request', async ({ page }) => {
  await page.route('**/api/github', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().checks
        ? [{ name: 'nav-mobile', result: 'failed', state: 'FAILURE' }]
        : {
            repo: 'acme/app',
            issues: [],
            unavailable: [],
            runs: [],
            pulls: [
              {
                title: 'Fix overflow',
                body: 'Patch',
                labels: [],
                url: 'https://github.com/acme/app/pull/99',
                number: 99,
              },
            ],
          },
    }),
  )
  await go(page, 'GitHub')
  await button(page, 'Connect').click()
  await button(page, 'Load checks').click()
  await button(page, 'Investigate failures').click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(/nav-mobile/)
  await expect(page.getByLabel('Codex agent')).toContainText('Tester')
})
test('specialist presets, extraction and one-time schedules prepare editable drafts', async ({
  page,
}) => {
  await go(page, 'Agents')
  await go(page, 'Specialist templates')
  await page.getByRole('menuitem', { name: 'Accessibility reviewer' }).click()
  const draft = page.getByRole('dialog')
  await expect(draft.getByLabel('Name', { exact: true })).toHaveValue(/\S+/)
  await expect(draft.getByLabel('Job title')).toHaveValue('Accessibility reviewer')
  await expect(draft.getByLabel('Instructions', { exact: true })).toHaveValue(
    /keyboard navigation and reduced motion/,
  )
  await page.keyboard.press('Escape')
  await go(page, 'Playbooks')
  await button(page, 'From session').click()
  await page.getByLabel('Find source session').fill('Fix navbar')
  await page.getByRole('dialog').getByText('Fix navbar overflow').first().click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Fix navbar overflow')
  await page.keyboard.press('Escape')
  await go(page, 'Automations')
  await button(page, 'New automation').click()
  await page.getByLabel('Repeat', { exact: true }).click()
  await page.getByRole('option', { name: 'Once', exact: true }).click()
  await page.getByLabel(/Enable schedule for/).click()
  await expect(page.getByLabel('Next run', { exact: true })).toBeVisible()
})
test('knowledge markdown import populates editor and detects a second copy', async ({ page }) => {
  await go(page, 'Knowledge')
  const file = {
    name: 'access.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# Navigation standard\n\nMaintain visible focus.'),
  }
  await page.getByLabel('Local reference file').setInputFiles(file)
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Navigation standard')
  await button(page, 'Save reference').click()
  await page.getByLabel('Local reference file').setInputFiles(file)
  await expect(page.getByRole('dialog')).toContainText('Reference already exists')
})

test('scope a verification session to local source without copying contents or executing it', async ({
  page,
}) => {
  await go(page, 'Workspace details')
  await button(page, 'Browse source').click()
  await button(page, 'Add file').click()
  await button(page, 'Test').click()
  await page.getByLabel('Objective').fill('Check the documented launch command')
  await page.getByLabel('Verification script').click()
  await page.getByRole('option', { name: 'pnpm run test', exact: true }).click()
  await button(page, 'Prepare session').click()
  const draft = page.getByLabel('Instructions', { exact: true })
  await expect(draft).toHaveValue(/README\.md/)
  await expect(draft).toHaveValue(/pnpm run test/)
  await expect(draft).not.toHaveValue(/# Software Factory/)
  await expect(page.getByLabel('Codex agent')).toContainText('Tester')
  await button(page, 'Add to queue').click()
  await expect(page.locator('.inspector')).toContainText('Check the documented launch command')
})
test('save a resolution for a friction item and revisit it', async ({ page }) => {
  await go(page, 'Friction')
  await page
    .getByRole('textbox', { name: 'Friction', exact: true })
    .fill('Missing integration fixture')
  await button(page, 'Log friction').click()
  const issue = page
    .locator('section.issue')
    .filter({ hasText: 'Missing integration fixture' })
    .first()
  await issue.getByText('Record resolution').click()
  await issue.getByLabel('Resolution notes').fill('Added isolated database fixture')
  await issue.getByText('Save resolution').click()
  await issue.getByText('Resolve', { exact: true }).click()
  await page.reload()
  await go(page, 'Friction')
  await page.getByRole('tab', { name: 'Resolved' }).click()
  await expect(issue).toContainText('Added isolated database fixture')
})

test('drag, collapse, restore and reset navigation and nested editor dividers', async ({
  page,
}) => {
  const width = async (selector: string) => (await page.locator(selector).boundingBox())!.width
  async function drag(selector: string, dx: number) {
    const grip = page.locator(selector)
    const box = (await grip.boundingBox())!
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y, { steps: 6 })
    await page.mouse.up()
  }
  await go(page, 'Codebase')
  await expect(page.locator('.source-grid')).toBeVisible()
  const nav = await width('.rail')
  await drag('.sidebar-grip', 48)
  await expect.poll(() => width('.rail')).toBeGreaterThan(nav + 30)
  await go(page, 'Toggle navigation labels')
  await expect.poll(() => width('.rail')).toBe(72)
  await go(page, 'Toggle navigation labels')
  await expect.poll(() => width('.rail')).toBeGreaterThan(nav + 30)
  const left = '[aria-label="Resize Source explorer"]'
  const right = '[aria-label="Resize Task brief"]'
  await page.getByLabel('Objective').fill('Preserve this draft')
  const initial = await width('.source-grid section')
  await drag(left, 52)
  await expect.poll(() => width('.source-grid section')).toBeGreaterThan(initial + 34)
  const third = await width('.source-grid aside')
  await drag(right, -43)
  await expect.poll(() => width('.source-grid aside')).toBeGreaterThan(third + 25)
  await go(page, 'Team')
  await go(page, 'Codebase')
  await expect(page.getByLabel('Objective')).toHaveValue('Preserve this draft')
  await expect.poll(() => width('.source-grid section')).toBeGreaterThan(initial + 34)
  await page.locator(left).dblclick()
  await expect
    .poll(async () => Math.abs((await width('.source-grid section')) - initial))
    .toBeLessThan(4)
  await page.reload()
  await expect.poll(() => width('.rail')).toBeGreaterThan(nav + 30)
  await go(page, 'Team')
  const channel = await width('.team-channels')
  await page.getByLabel('Resize Channels', { exact: true }).press('ArrowRight')
  await expect.poll(() => width('.team-channels')).toBeGreaterThan(channel + 5)
  await page.setViewportSize({ width: 390, height: 740 })
  await expect(button(page, 'Post')).toBeInViewport({ ratio: 1 })
})

test('a reply can include a versioned project reference without sending', async ({ page }) => {
  await page.locator('.session-row').first().click()
  await go(page, 'Insert knowledge')
  await page.getByRole('menuitem', { name: 'Review standards' }).click()
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
    /Reference · Review standards \(v1\)/,
  )
})

test('agent runtime survives reload and reaches the Codex turn', async ({ page }) => {
  await go(page, 'Agents')
  await go(page, 'Configure Builder')
  await page.getByRole('combobox', { name: 'Codex model' }).click()
  await page.getByRole('option', { name: 'fixture-codex', exact: true }).click()
  await page.getByRole('combobox', { name: 'Reasoning effort' }).click()
  await page.getByRole('option', { name: 'xhigh' }).click()
  await button(page, 'Save agent').click()
  await expect(page.getByText('fixture-codex · xhigh effort')).toBeVisible()
  await page.reload()
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Verify runtime routing')
  const launch = page.waitForResponse((r) => r.url().endsWith('/api/start'), { timeout: 15000 })
  await page.getByText('Run with Codex').click()
  const response = await launch
  expect(response.ok()).toBeTruthy()
  expect(response.request().postDataJSON()).toMatchObject({
    model: 'fixture-codex',
    effort: 'xhigh',
  })
  await expect(page.locator('.inspector')).toContainText('fixture-codex')
  await expect(page.locator('.log')).toContainText('Factory ready', { timeout: 15000 })
})
test('phase close-ups cycle between workers and restore the floor', async ({ page }) => {
  await page.locator('[data-zone=Review]').click()
  await expect(page.locator('.phase-stream .log')).toBeVisible()
  const selected = await page.locator('.phase-picker strong').innerText()
  await button(page, 'Next session').click()
  await expect(page.locator('.phase-picker strong')).not.toHaveText(selected)
  await go(page, 'Session stream')
  await expect(page.locator('.phase-stream .log')).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.floor')).toHaveAttribute('data-phase', 'Friction')
  await page.keyboard.press('Escape')
  await expect(page.locator('.camera')).toContainText('100%')
  await go(page, 'Activity bubbles')
  await expect(page.locator('.speech')).toHaveCount(0)
})
test('side chat exchanges leave the source conversation intact', async ({ page }) => {
  await go(page, 'Sessions')
  await page.locator('.row').first().click()
  // Sample sessions belong to a different project. Their context must not
  // be dispatched to the current checkout.
  await expect(page.locator('.inspector')).toBeVisible()
  await expect(page.getByTitle('Side chats')).toHaveCount(0)
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Check local checkout')
  await button(page, 'Run with Codex').click()
  await expect(page.locator('.inspector .status')).toContainText('In review', { timeout: 15000 })
  await go(page, 'Side chats')
  await page.getByLabel('Side chat question').fill('Explain the plan')
  await button(page, 'Ask Codex').click()
  const chat = page.locator('[data-slot="popover-content"]')
  await expect(chat.locator('.log')).toContainText('Factory ready')
  const question = page.getByLabel('Side chat question')
  await question.fill('And what else?')
  await chat.getByRole('button', { name: 'New', exact: true }).click()
  await expect(question).toHaveValue('')
  await question.fill('Separate unsent question')
  await chat.getByTitle('Explain the plan').click()
  await expect(question).toHaveValue('And what else?')
  await expect(button(page, 'Ask Codex')).toBeEnabled()
  await question.press('Enter')
  await expect(chat.locator('.log')).toContainText('Factory resumed')
  await chat.getByRole('button', { name: 'New', exact: true }).click()
  await expect(question).toHaveValue('Separate unsent question')
  await page.keyboard.press('Escape')
  await expect(page.locator('.inspector')).not.toContainText('Explain the plan')
})
test('named agents and an extra verification step run in a saved team', async ({ page }) => {
  await go(page, 'Agents')
  await go(page, 'Configure Builder')
  await page.getByLabel('Name', { exact: true }).fill('Nova')
  await button(page, 'Save agent').click()
  await go(page, 'Teams')
  await button(page, 'New team').click()
  await page.getByLabel('Team name').fill('Shipping')
  await button(page, 'Add step').click()
  await page.getByLabel('Brief 4').fill('Check keyboard movement')
  await button(page, 'Save team').click()
  await page.reload()
  await go(page, 'Teams')
  const row = page.locator('.team-plan').filter({ hasText: 'Shipping' })
  await expect(row).toContainText('Nova')
  await row.getByText('Use in goal').click()
  await page.getByLabel('Goal title').fill('Check pipeline')
  await page.getByLabel('Desired result').fill('Verify loading')
  await page.getByLabel('Success criteria').fill('Loads a transcript')
  await button(page, 'Start goal').click()
  await expect(page.getByText('9 turns complete · 2/2 Tester checks', { exact: true })).toBeVisible(
    { timeout: 20000 },
  )
  await expect(page.getByText(/Reviewer accepted the evidence/)).toBeVisible({ timeout: 15000 })
})

test('inspect workload, silence the floor and keep session display preferences after reload', async ({
  page,
}) => {
  await go(page, 'Inspect workload by phase')
  const attention = page.getByRole('menuitemcheckbox', { name: 'Needs attention only' })
  await attention.click()
  await expect(attention).toBeChecked()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/workload.png' })
  await page.keyboard.press('Escape')
  await go(page, 'Quiet mode')
  await expect(page.getByTitle('Toggle labels')).toBeDisabled()
  await go(page, 'Quiet mode')
  await expect(page.getByTitle('Toggle labels')).toBeEnabled()
  await go(page, 'Sessions')
  await go(page, 'List display')
  await page.getByRole('menuitemradio', { name: 'Stage', exact: true }).click()
  await go(page, 'List display')
  await page.getByRole('menuitemcheckbox', { name: 'Compact rows' }).click()
  await page.keyboard.press('Escape')
  const group = page.getByRole('checkbox', { name: 'Select group Review', exact: true })
  await group.click()
  await expect(group).toBeChecked()
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/sessions-grouped.png' })
  await page.reload()
  await go(page, 'Sessions')
  await expect(group).not.toBeChecked()
  await go(page, 'List display')
  await expect(page.getByRole('menuitemcheckbox', { name: 'Compact rows' })).toBeChecked()
})

test('a cold Sessions split keeps the workspace gutter and checkbox gap', async ({ page }) => {
  await expect(page.locator('.factory')).toHaveCSS('--work-inset', '10px')
  await go(page, 'Sessions')
  await page.getByTitle('Fix navbar overflow', { exact: true }).first().click()
  await expect(page.locator('.inspector')).toBeVisible()
  for (const width of [1440, 1220]) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => document.fonts.ready)
    const tasks = page.locator('.tasks')
    const x = async (selector: string) => (await tasks.locator(selector).first().boundingBox())!.x
    const edge = (await tasks.boundingBox())!.x
    for (const item of [
      '.sessionbar h2',
      '.list-context button',
      'th [role=checkbox]',
      'td [role=checkbox]',
    ]) {
      await expect.poll(async () => Math.round((await x(item)) - edge)).toBe(10)
    }
    const box = (await tasks.locator('td [role=checkbox]').first().boundingBox())!
    expect((await x('.session-name strong')) - box.x - box.width).toBeGreaterThanOrEqual(8)
    if (process.env.FACTORY_EVIDENCE)
      await tasks.screenshot({
        path: process.env.FACTORY_EVIDENCE + '/sessions-split-' + width + '.png',
      })
  }
})

test('expanding a dialog preserves edits and keyboard dismissal', async ({ page }) => {
  await button(page, 'New session').click()
  const modal = page.getByRole('dialog')
  const field = modal.getByLabel('Instructions', { exact: true })
  await field.fill('Keep the draft while resizing')
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const before = (await modal.boundingBox())!.width
    await button(page, 'Expand dialog').click()
    await expect.poll(async () => (await modal.boundingBox())!.width).toBeGreaterThan(before)
    await expect(field).toHaveValue('Keep the draft while resizing')
    await button(page, 'Restore dialog size').click()
    await expect.poll(async () => (await modal.boundingBox())!.width).toBe(before)
    expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/dialog-' + width + '.png' })
  }
  await page.keyboard.press('Escape')
  await expect(modal).not.toBeVisible()
})

test('settings retain nested workspace edits and restore focus', async ({ page }) => {
  await go(page, 'Settings')
  await page.getByText('Runner & diagnostics', { exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await expect(settings.getByText(/codex-cli test-fixture/)).toBeVisible()
  await settings.getByRole('tab', { name: 'Layout' }).click()
  await settings.getByRole('switch', { name: 'Show agent desk' }).click()
  const customize = settings.getByRole('button', { name: 'Customize workspace' })
  await customize.click()
  const dialog = page.getByRole('dialog', { name: 'Customize workspace' })
  await expect(dialog.getByRole('switch', { name: 'Show agent desk' })).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(settings).toBeVisible()
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 800 })
    expect(
      await settings.locator('.settings-body').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/settings-' + width + '.png' })
  }
  await settings.getByRole('tab', { name: 'Samples' }).click()
  await expect(settings.getByRole('switch', { name: 'Sample sessions' })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(settings).not.toBeVisible()
})
