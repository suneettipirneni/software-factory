import { test, expect, type Page } from '@playwright/test'
import { createLanding } from '../server/production/lander'
import type { ProductionState } from '../shared/production/contracts'

// Chromium can briefly lack a compositor surface after a WebGL page closes.
async function captureFrame(page: Page) {
  let frame = ''
  await expect(async () => {
    frame = (await page.screenshot({ type: 'jpeg' })).toString('base64')
    expect(frame).toBeTruthy()
  }).toPass({ timeout: 5000 })
  return frame
}

test('simulated QA browser follows only its open session and distinguishes stale or missing evidence', async ({
  page,
  baseURL,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('404 (Not Found)'))
      errors.push(message.text())
  })
  const result = await page.request.post('/api/info', {
    headers: { Origin: new URL(baseURL!).origin, 'X-Factory': '1' },
    data: {},
  })
  expect(result.ok()).toBeTruthy()
  const { project } = await result.json()
  const message = { id: 'brief', author: 'You', body: 'Show project activity.', created: 10 }
  const id = crypto.randomUUID()
  const session = {
    run: crypto.randomUUID(),
    candidate: 1 as const,
    tester: 'Amir',
    layout: { width: 320 as const, warnings: ['overflow' as const] },
    actions: 4,
    live: true,
  }
  const state: ProductionState = {
    revision: 0,
    skills: {
      'design-principles': 'Clear typography',
      'project-goals': 'Show activity',
      'empirical-research': 'node --test',
    },
    trials: [],
    history: [],
    landing: createLanding(),
    tickets: [
      {
        id,
        phase: 'building',
        title: 'Show project activity',
        source: 'Team brief',
        sources: ['Team brief'],
        claim: message.body,
        goal: 'Show activity',
        principle: 'Clear typography',
        verify: 'node --test',
        base: 'a'.repeat(40),
        models: ['a', 'b', 'c', 'd'],
        qaBrowser: session,
        origins: [
          {
            kind: 'team',
            thread: { root: 'brief', channel: 'general', selected: 'brief', messages: [message] },
          },
        ],
      },
    ],
  }
  await page.setViewportSize({ width: 960, height: 600 })
  await page.setContent(
    '<main style="font:24px system-ui;padding:24px"><h1>Activity</h1><p>There are no updates.</p></main>',
  )
  const initialImage = await captureFrame(page)
  await page.locator('main p').evaluate((el) => (el.textContent = 'Showing the last seven days.'))
  const image = await captureFrame(page)
  await page.route('**/api/state', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().key
        ? { revision: '1' }
        : { team: [{ ...message, repo: project, channel: 'general' }], tasks: [] },
    }),
  )
  await page.route('**/api/production', (route) => route.fulfill({ json: state }))
  let release!: () => void
  const delayed = new Promise<void>((resolve) => {
    release = resolve
  })
  let blockFirst = false
  let reads = 0
  let mode: 'live' | 'expired' | 'saved' | 'other' = 'live'
  await page.route('**/api/production/browser', async (route) => {
    const request = route.request()
    expect(request.method()).toBe('POST')
    expect(request.headers()['x-factory']).toBe('1')
    const { step, ...target } = request.postDataJSON()
    expect(target).toEqual({ project, id, run: session.run })
    const actions = ['click (160, 100)', 'type', 'press Enter', 'click (120, 48)']
    const steps = ['Opened preview', ...actions].map((label, index) => ({
      index,
      label,
      desk: index === 4 ? 2 : 1,
      at: 1700000000000 + index * 2000,
    }))
    reads++
    if (blockFirst && step === 0) await delayed
    if (mode === 'expired')
      return route.fulfill({ status: 404, json: { error: 'The browser session expired.' } })
    return route.fulfill({
      json: {
        image: step === 0 ? initialImage : image,
        width: 960,
        height: 600,
        live: mode === 'live',
        candidate: mode === 'other' ? 0 : 1,
        actions,
        steps,
        desk: steps[step ?? actions.length].desk,
        step: step ?? actions.length,
      },
    })
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const previews = page.getByRole('region', { name: 'QA previews' })
  await expect(previews).toHaveCount(1)
  const watch = previews.getByRole('button', { name: 'Watch QA' })
  await expect(watch).toBeVisible()
  await expect(watch.locator('img')).toBeVisible()
  await expect(watch).toContainText('Live')
  await expect.poll(() => reads).toBeGreaterThan(1)
  await watch.click()
  const dialog = page.getByRole('dialog', { name: 'QA browser' })
  await expect(dialog.getByText('Live', { exact: true })).toBeVisible()
  const screenshot = dialog.getByRole('img', { name: /build B/ })
  await expect.poll(() => screenshot.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(960)
  await expect(dialog.locator('.qa-caption')).toContainText('Desk 2')
  await expect(dialog.getByRole('listitem')).toHaveCount(5)
  await expect(dialog.locator('.qa-pointer')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Next step' })).toBeDisabled()
  await page.screenshot({ path: info.outputPath('live.png') })
  await dialog.getByRole('button', { name: 'Previous step' }).click()
  await expect(dialog.getByText('Playback')).toBeVisible()
  await expect(dialog.getByText('Step 4 of 5')).toBeVisible()
  await expect(dialog.locator('.qa-caption')).toContainText('Desk 1')
  await expect(dialog.locator('.qa-pointer')).toHaveCount(0)
  await expectStopped()
  await page.keyboard.press('ArrowLeft')
  await expect(dialog.getByText('Step 3 of 5')).toBeVisible()
  await dialog.getByRole('button', { name: /Open app/ }).click()
  await expect(dialog.getByText('Step 1 of 5')).toBeVisible()
  expect(await screenshot.getAttribute('src')).toBe('data:image/jpeg;base64,' + initialImage)
  await expect(dialog.getByRole('button', { name: 'Previous step' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Next step' }).click()
  await expect(dialog.getByText('Step 2 of 5')).toBeVisible()
  blockFirst = true
  const late = page.waitForRequest(
    (request) => request.url().endsWith('/production/browser') && request.postDataJSON().step === 0,
  )
  await dialog.getByRole('button', { name: /Open app/ }).click()
  await late
  await dialog.getByRole('button', { name: 'Back to live' }).click()
  await expect(dialog.getByText('Live', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Step 5 of 5')).toBeVisible()
  release()
  mode = 'expired'
  await expect(dialog.getByText('Updates stopped')).toBeVisible()
  await expect(dialog.getByText('Step 5 of 5')).toBeVisible()
  expect(await screenshot.getAttribute('src')).toBe('data:image/jpeg;base64,' + image)
  await expect(screenshot).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(watch).toBeFocused()
  await watch.click()
  await expect(dialog.getByText('No frame available')).toBeVisible()
  await expect(screenshot).toHaveCount(0)
  const retry = dialog.getByRole('button', { name: 'Retry' })
  mode = 'other'
  await retry.click()
  await expect(dialog.getByText('No matching frame is available.')).toBeVisible()
  await expect(screenshot).toHaveCount(0)
  mode = 'saved'
  await retry.click()
  await expect(dialog.getByText('Last frame', { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await expect.poll(() => dialog.evaluate((el) => el.clientWidth)).toBeGreaterThan(1850)
  await expect.poll(() => dialog.evaluate((el) => el.clientHeight)).toBeGreaterThan(1010)
  await page.setViewportSize({ width: 320, height: 480 })
  await expect
    .poll(() => dialog.locator('.qa-viewport').evaluate((el) => el.clientWidth))
    .toBeGreaterThan(270)
  await page.setViewportSize({ width: 320, height: 740 })
  await expect.poll(() => dialog.evaluate((el) => el.clientWidth >= el.scrollWidth)).toBe(true)
  await expect(dialog.locator('[aria-current="step"]')).toBeInViewport({ ratio: 0.98 })
  await page.screenshot({ path: info.outputPath('last-mobile.png') })
  await dialog.getByRole('button', { name: 'Expand window' }).click()
  await expect.poll(() => dialog.evaluate((el) => el.clientWidth)).toBe(320)
  await dialog.getByRole('button', { name: 'Restore window' }).click()
  await dialog.getByRole('button', { name: 'Actual size' }).click()
  await expect.poll(() => screenshot.evaluate((el) => el.clientWidth)).toBe(960)
  await expect.poll(() => dialog.evaluate((el) => el.clientWidth >= el.scrollWidth)).toBe(true)
  await dialog.getByRole('button', { name: 'Fit frame' }).click()
  async function expectStopped() {
    const count = reads
    await page.waitForTimeout(1250)
    expect(reads).toBe(count)
  }
  await expectStopped()
  await page.keyboard.press('Escape')
  mode = 'live'
  await watch.click()
  await expect(dialog.getByText('Live', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(watch.locator('img')).toBeVisible()
  const summary = 'Checked the empty activity view.'
  state.tickets[0].qaBrowser = { ...session, live: false, summary, verdict: 'inconclusive' }
  state.tickets[0].phase = 'failed'
  state.revision++
  mode = 'saved'
  await page.getByRole('button', { name: 'QA browser', exact: true }).click()
  await expect(dialog).toContainText(summary)
  await expect(dialog).toContainText('inconclusive')
  await expect(dialog).toContainText('Amir')
  await expect(dialog).toContainText('Opening layout at 320px · content extends off-screen.')
  expect(errors).toEqual([])
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.screenshot({ path: info.outputPath('review.png') })
  await expect(screenshot).toBeVisible()
})

test('simulated independent reviews distinguish the desktop summary from the narrow replay', async ({
  page,
  baseURL,
}, info) => {
  const result = await page.request.post('/api/info', {
    headers: { Origin: new URL(baseURL!).origin, 'X-Factory': '1' },
    data: {},
  })
  const { project, rootPin } = await result.json()
  const message = {
    id: 'review',
    author: 'You',
    body: 'Keep my draft after invalid input.',
    created: 10,
  }
  const run = crypto.randomUUID()
  const id = crypto.randomUUID()
  const state: ProductionState = {
    revision: 0,
    skills: {
      'design-principles': 'Keep drafts',
      'project-goals': 'Keep work',
      'empirical-research': 'Test edits',
    },
    trials: [],
    history: [],
    landing: createLanding(),
    tickets: [
      {
        id,
        phase: 'building',
        title: 'Keep drafts',
        source: 'Team',
        sources: ['Team'],
        claim: message.body,
        goal: 'Keep work',
        principle: 'Keep drafts',
        verify: 'node --test',
        base: 'a'.repeat(40),
        models: ['a', 'b', 'c', 'd'],
        origins: [
          {
            kind: 'team',
            thread: {
              root: message.id,
              channel: 'general',
              selected: message.id,
              messages: [message],
            },
          },
        ],
        acceptance: { candidate: 0, ready: true, summary: 'Drafts stay editable.' },
        qaBrowser: { run, narrow: true, candidate: 0, live: true, actions: 2, tester: 'Rae' },
      },
    ],
  }
  const ticket = state.tickets[0]
  const session = ticket.qaBrowser!
  await page.setViewportSize({ width: 390, height: 844 })
  await page.setContent('<main><p>Draft saved</p></main>')
  const image = await captureFrame(page)
  await page.route('**/api/state', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().key
        ? { revision: '1' }
        : { team: [{ ...message, repo: project, channel: 'general' }], tasks: [] },
    }),
  )
  await page.route('**/api/production', (route) => route.fulfill({ json: state }))
  await page.route('**/api/production/browser', (route) => {
    expect(route.request().postDataJSON().run).toBe(run)
    const actions = ['type', 'press Enter']
    const steps = ['Opened preview', ...actions].map((label, index) => ({
      index,
      label,
      at: 1700000000000 + index * 2000,
    }))
    return route.fulfill({
      json: {
        width: 390,
        height: 844,
        live: session.live,
        candidate: 0,
        image,
        actions,
        steps,
        step: 2,
      },
    })
  })
  const url = '/#root=' + rootPin + '&team=1'
  await page.goto(url)
  const watch = page.getByRole('button', { name: 'Watch QA', exact: true })
  await expect(watch).toContainText('Phone layout')
  await watch.click()
  const dialog = page.getByRole('dialog', { name: 'QA browser' })
  await expect(dialog).toContainText('Testing edge cases at 390px')
  await expect(dialog.locator('.qa-reviews')).toHaveCount(0)
  await page.keyboard.press('Escape')
  const desktop = {
    tester: 'Amir',
    run: crypto.randomUUID(),
    summary: 'Saved a draft and reopened it.',
    actions: 5,
  }
  const challenge = 'Invalid input erased the draft.'
  session.live = false
  session.verdict = 'failed'
  session.summary = challenge
  ticket.phase = 'failed'
  ticket.productReview = {
    desktop,
    mode: 'narrow',
    verdict: 'failed',
    candidate: 0,
    summary: challenge,
    run,
    reviewer: 'Rae',
  }
  state.revision++
  await page.goto('about:blank')
  await page.goto(url)
  const replay = page.getByRole('button', { name: 'QA browser', exact: true })
  await replay.click()
  await expect(dialog).toContainText('Issue found')
  await expect(dialog.getByText(challenge, { exact: false }).last()).toBeVisible()
  await dialog.locator('summary').filter({ hasText: 'Desktop' }).click()
  await expect(dialog.locator('.qa-reviews')).toContainText(desktop.summary)
  await page.keyboard.press('Escape')
  session.verdict = ticket.productReview.verdict = 'passed'
  session.summary = ticket.productReview.summary =
    'Corrected invalid input without losing the draft.'
  ticket.localApiRequired = true
  ticket.productReview.desktop!.api = { reads: 3, writes: 1 }
  session.api = { reads: 1, writes: 2 }
  ticket.phase = 'queued'
  ticket.approval = { branch: 'refs/heads/main', commit: 'b'.repeat(40) }
  ticket.result = {
    verdict: 'winner',
    winner: 0,
    patch: 'saved',
    assessment: 'Passed',
    rounds: 1,
    evidence: [],
  }
  state.revision++
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('about:blank')
  await page.goto(url)
  await page.locator('summary').filter({ hasText: 'Checks passed' }).click()
  const reviews = page.locator('.qa-reviews')
  await expect(reviews.getByText('Passed', { exact: true })).toHaveCount(2)
  await reviews.locator('summary').filter({ hasText: 'Phone layout' }).click()
  await expect(reviews.locator('details[open]')).toContainText(session.summary)
  await expect(reviews.locator('details[open]')).toContainText('1 read · 2 writes')
  await reviews.locator('summary').filter({ hasText: 'Desktop' }).click()
  await expect(reviews.getByText('3 reads · 1 write', { exact: false })).toBeVisible()
  await expect(page.getByText('node server.mjs', { exact: true })).toBeVisible()
  const approve = page.getByRole('button', { name: 'Approve & merge' })
  await expect(approve).toBeEnabled()
  await page.screenshot({ path: info.outputPath('reviews-mobile.png') })
  const previewCalls: string[] = []
  const sessions = new Set<string>()
  await page.route('**/api/production/preview', (route) => {
    const input = route.request().postDataJSON()
    expect(input.commit).toBe(ticket.approval!.commit)
    previewCalls.push(input.type)
    if (input.type === 'open') {
      sessions.add(input.session)
      return route.fulfill({
        json: {
          html: `<button onclick="fetch('/api/sample',{method:'POST'}).then(r=>r.json()).then(data=>document.querySelector('output').textContent=data.count)">Record</button><output>0</output>`,
        },
      })
    }
    expect(sessions.has(input.session)).toBeTruthy()
    if (input.type === 'close') return route.fulfill({ json: {} })
    expect(input.request).toMatchObject({ method: 'POST', path: '/api/sample' })
    return route.fulfill({ json: { status: 200, body: '{"count":1}' } })
  })
  await page.getByRole('button', { name: 'Try app' }).click()
  const app = page
    .frameLocator('iframe[title="Running app"]')
    .frameLocator('iframe[title="App content"]')
  await app.getByText('Record').click()
  await expect(app.locator('output')).toHaveText('1')
  await page.getByRole('button', { name: 'Restart', exact: true }).click()
  await expect(app.locator('output')).toHaveText('0')
  await page.keyboard.press('Escape')
  await expect.poll(() => previewCalls.filter((s) => s === 'close').length).toBe(2)
  expect(sessions.size).toBe(2)
  ticket.productReview.run = desktop.run
  state.revision++
  await page.goto('about:blank')
  await page.goto(url)
  await expect(replay).toContainText('Out of date')
  await expect(approve).toBeDisabled()
  await expect(reviews).toHaveCount(0)
})
