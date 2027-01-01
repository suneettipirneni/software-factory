import { initialTasks } from '../src/tasks/data'
import AxeBuilder from '@axe-core/playwright'
import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import type { ProductionState, ProductionRequest } from '../shared/production/contracts'
import { dispatch } from '../server/production/operations'
import { createLanding } from '../server/production/lander'
import { interrupt } from '../server/production/run'

import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { startFactory } from '../server/service'
test.describe('Production on a temporary Git project', () => {
  test.setTimeout(90000)
  test.use({
    baseURL: async ({ rendererDir }, use, info) => {
      const cwd = mkdtempSync(join(tmpdir(), 'production-browser-'))
      const old = process.env.FACTORY_DB
      process.env.FACTORY_DB = ':memory:'
      let app: Awaited<ReturnType<typeof startFactory>> | undefined
      try {
        const git = (...args: string[]) =>
          execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd })
        const plain = info.tags.includes('@plain-folder')
        if (!plain) git('init', '-q', '-b', 'main')
        writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 0')
        writeFileSync(
          join(cwd, 'answer.test.cjs'),
          "require('node:test')('answer',()=>require('node:assert/strict').equal(require('./answer.cjs'),42))",
        )
        copyFileSync(resolve('tests/fixtures/production-timing.cjs'), join(cwd, 'timing.test.cjs'))
        if (plain) writeFileSync(join(cwd, '.env'), 'TEST=excluded')
        else git('add', '.')
        if (!plain)
          git(
            '-c',
            'user.name=Fixture',
            '-c',
            'user.email=fixture@localhost',
            'commit',
            '-qm',
            'baseline',
          )
        app = await startFactory(
          cwd,
          0,
          rendererDir,
          resolve('tests/fixtures/production-codex.cjs'),
        )
        await use(app.url)
      } finally {
        app?.close()
        if (old === undefined) delete process.env.FACTORY_DB
        else process.env.FACTORY_DB = old
        rmSync(cwd, { recursive: true, force: true })
      }
    },
  })
  test.describe('saved roster', () => {
    test.use({ legacyAgents: true })
    test('a reversed decline and a specialist request keep a single delivery', async ({
      page,
    }, info) => {
      const actions: ProductionRequest['action'][] = []
      let chats = 0
      page.on('request', (r) => {
        if (r.url().endsWith('/api/start')) chats++
        if (r.url().endsWith('/api/production')) {
          const action = r.postDataJSON().action
          if (['steer', 'intake', 'staffGoal'].includes(action.type)) actions.push(action)
        }
      })
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const field = page.getByLabel('Team message', { exact: true })
      await page.goto('/')
      await page.getByTitle('Team', { exact: true }).click()
      await field.fill(
        'Hang fixture. Can we fix the default answer across the web app and redesign the modal?',
      )
      await field.press('Enter')
      await button('Not now').click()
      await expect(button('Not now')).toHaveCount(0)
      await field.fill('yes')
      await expect(button('Yes, go ahead')).toHaveCount(0)
      await field.fill("actually let's do it")
      await expect(button('Yes, go ahead')).toBeEnabled()
      await field.press('Enter')
      await expect.poll(() => actions.length).toBe(1)
      await expect(button('Open session').first()).toBeVisible()
      await field.fill('actually hire more agents that are better suited for this kind of tasking')
      await expect(button('Update team')).toBeEnabled()
      await page.screenshot({ path: info.outputPath('staffing.png') })
      await field.press('Enter')
      await expect.poll(() => actions.length).toBe(2)
      expect(actions.map((a) => a.type)).toEqual(['intake', 'staffGoal'])
      const change = actions[1]
      if (change.type !== 'staffGoal') throw Error('Expected a staffing change')
      expect(change.crew?.builders.map((b) => b.jobTitle)).toEqual(
        expect.arrayContaining(['Frontend engineer', 'Product designer']),
      )
      expect(change.crew?.reviewers.some((a) => a.jobTitle === 'Accessibility reviewer')).toBe(true)
      await expect(field).toHaveText('')
      await field.fill('Update the result to 42. Resume fixture')
      await field.press('Enter')
      await expect(
        page.getByRole('button', { name: /Fix the default answer.*Ready to merge/ }).last(),
      ).toBeVisible({ timeout: 30000 })
      expect(actions.map((a) => a.type)).toEqual(['intake', 'staffGoal', 'steer'])
      expect(chats).toBe(1)
      await page.screenshot({ path: info.outputPath('review.png') })
    })
  })
  test(
    'unversioned project keeps its issue through setup, reload and isolated review',
    { tag: '@plain-folder' },
    async ({ page }, info) => {
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      let starts = 0
      let modelReads = 0
      page.on('request', (r) => {
        if (r.url().endsWith('/api/models')) modelReads++
        if (r.url().endsWith('/api/production') && r.postDataJSON().action.type === 'intake')
          starts++
      })
      await page.goto('/')
      await page.getByTitle('Board', { exact: true }).click()
      await button('New issue').click()
      await page.getByLabel('Issue title').fill('Fix the backend API default answer')
      await page
        .getByRole('dialog')
        .getByLabel('Description', { exact: true })
        .fill('Return 42 instead of zero.')
      await button('Create issue').click()
      await expect(page.locator('.kb-card')).toContainText('ISS-1')
      await page.getByTitle('Team', { exact: true }).click()
      await expect(button('Review project files')).toBeEnabled()
      await expect(button('Retry start')).toHaveCount(0)
      await page.screenshot({ path: info.outputPath('setup.png') })
      await button('Review project files').click()
      const list = page.getByLabel('Files in the starting snapshot')
      await expect(list).toContainText('answer.cjs')
      await expect(list).not.toContainText('.env')
      await page.setViewportSize({ width: 320, height: 640 })
      await expect(button('Save starting point')).toBeInViewport()
      await page.screenshot({ path: info.outputPath('preview-small.png') })
      await button('Cancel').click()
      await page.setViewportSize({ width: 1440, height: 900 })
      const field = page.getByLabel('Team message', { exact: true })
      await field.fill('Go ahead')
      await expect(button('Not now')).toHaveCount(0)
      await field.press('Enter')
      await expect(button('Save and start')).toBeVisible()
      expect(modelReads).toBe(0)
      await button('Save and start').click()
      await expect.poll(() => starts).toBe(1)
      expect(modelReads).toBeGreaterThan(0)
      await page.evaluate('window.__factoryFlushWrites()')
      await page.reload()
      await page.getByTitle('Team', { exact: true }).click()
      await expect(page.locator('[data-work-link="ISS-1"]')).toHaveCount(1)
      expect(starts).toBe(1)
      await expect(button('Approve & merge')).toBeEnabled({ timeout: 35000 })
      expect(starts).toBe(1)
      await page.screenshot({ path: info.outputPath('first-review.png') })
    },
  )
  test('one issue session follows the admitted work from live chat through reload and review', async ({
    page,
  }, info) => {
    const actions: string[] = []
    page.on('request', (r) => {
      if (r.url().endsWith('/api/start')) actions.push('start')
      if (r.url().endsWith('/api/production') && r.postDataJSON().action.type !== 'read')
        actions.push(r.postDataJSON().action.type)
    })
    const go = (name: string) => page.getByTitle(name, { exact: true }).click()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const session = page.getByRole('button', { name: /Open team session · ISS-1/ })
    const panel = page.getByRole('article', { name: 'Issue work · ISS-1' })
    await page.goto('/')
    await go('Board')
    await button('New issue').click()
    await page
      .getByLabel('Issue title')
      .fill('Live loop fixture · Fix the backend API default answer')
    await button('Create issue').click()
    await expect(page.locator('.kb-card')).toContainText('ISS-1')
    await go('Sessions')
    await expect(session).toHaveCount(0)
    await go('Team')
    await button('Yes, go ahead').click()
    await expect(page.getByRole('button', { name: /^Stop work · / })).toBeEnabled()
    await go('Sessions')
    await expect(session).toHaveCount(1)
    await expect(page.getByText('No sessions yet')).toHaveCount(0)
    await page.getByLabel('Search sessions', { exact: true }).fill('ISS-1')
    await session.click()
    await expect(
      page
        .locator('.team-timeline > .team-message[data-work-event]')
        .filter({ hasText: 'The existing answer is zero.' }),
    ).toHaveCount(1, { timeout: 16000 })
    await page.screenshot({ path: info.outputPath('session-live.png') })
    await page
      .locator('.team-channels button')
      .filter({ hasText: /^general/ })
      .click()
    await expect(panel).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Stop work · / })).toHaveCount(0)
    const handoff = button('#iss-1')
    await expect(handoff).toHaveCount(1)
    await page.screenshot({ path: info.outputPath('handoff.png') })
    await handoff.click()
    await expect(panel).toBeVisible()
    await go('Sessions')
    await page.getByRole('radio', { name: 'Board view' }).click()
    await expect(session).toHaveCount(1)
    await session.click()
    await expect(panel.getByRole('button', { name: 'Approve & merge', exact: true })).toBeEnabled({
      timeout: 35000,
    })
    await page.reload()
    await go('Sessions')
    await expect(session).toHaveCount(1)
    await page.getByLabel('Search sessions', { exact: true }).fill('The existing answer is zero')
    await session.click()
    await expect(panel).toContainText('Ready to merge')
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(panel).toBeInViewport()
    await page.screenshot({ path: info.outputPath('session-mobile.png') })
    await expect(page.locator('.team-channels [aria-current="page"]')).toContainText('iss-1')
    await expect(panel.getByRole('button', { name: 'Open session' })).toHaveCount(0)
    await expect(button('Approve & merge')).toBeVisible()
    expect(actions).toEqual(['intake'])
  })
  test('a late admission leaves a handoff without taking over the new channel or draft', async ({
    page,
  }) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.goto('/')
    await page.getByTitle('Board', { exact: true }).click()
    await button('New issue').click()
    await page
      .getByLabel('Issue title')
      .fill('Live loop fixture · Fix the backend API default answer')
    await button('Create issue').click()
    await expect(page.locator('.kb-card')).toContainText('ISS-1')
    await page.getByTitle('Team', { exact: true }).click()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const started = page.waitForRequest(
      (r) => r.url().endsWith('/api/production') && r.postDataJSON().action.type === 'intake',
    )
    await page.route('**/api/production', async (route) => {
      if (route.request().postDataJSON().action.type === 'intake') {
        await gate
      }
      await route.continue()
    })
    const field = page.getByLabel('Team message', { exact: true })
    try {
      await button('Yes, go ahead').click()
      await started
      await button('engineering').click()
      await field.fill('Keep this private draft')
    } finally {
      release()
    }
    await expect(button('iss-1')).toBeVisible()
    await expect(field).toHaveText('Keep this private draft')
    await expect(button('engineering Draft')).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('[data-work-event]')).toHaveCount(0)
    await button('iss-1').click()
    await field.fill('Also include empty results')
    await expect(button('Update brief')).toBeEnabled()
    await field.fill('')
    await button('engineering Draft').click()
    await expect(field).toHaveText('Keep this private draft')
  })
  test('a runner limit explains what to do beside saved drafts in Team', async ({ page }, info) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.goto('/')
    await page.getByTitle('Board', { exact: true }).click()
    await button('New issue').click()
    await page
      .getByLabel('Issue title')
      .fill('Runner limit fixture · Fix the backend API default answer')
    await button('Create issue').click()
    await expect(page.locator('.kb-card')).toContainText('ISS-1')
    await page.getByTitle('Team', { exact: true }).click()
    await button('Yes, go ahead').click()
    const panel = page.getByRole('article', { name: 'Issue work · ISS-1' })
    await expect(panel).toContainText('Wait for capacity to become available', { timeout: 35000 })
    await page.reload()
    await page.getByTitle('Team', { exact: true }).click()
    await button('#iss-1').click()
    await expect(panel).toContainText('Both drafts saved')
    await expect(panel).toContainText('Wait for capacity to become available')
    await expect(
      page.getByRole('button', { name: /^Resume verification · ISS-1 · / }),
    ).toBeEnabled()
    await expect(button('Approve & merge')).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText('synthetic-private-diagnostic')
    await page.screenshot({ path: info.outputPath('runner.png') })
  })
  test('a stalled ballot keeps saved work with the manager across reloads', async ({
    page,
  }, info) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.goto('/')
    await page.getByTitle('Board', { exact: true }).click()
    await button('New issue').click()
    await page
      .getByLabel('Issue title')
      .fill('Stalled ballot fixture · Fix the backend API default answer')
    await button('Create issue').click()
    await expect(page.locator('.kb-card')).toContainText('ISS-1')
    await page.getByTitle('Team', { exact: true }).click()
    await button('Yes, go ahead').click()
    await expect(page.getByText(/owns verification.*Both drafts saved/).first()).toBeVisible({
      timeout: 35000,
    })
    await page.reload()
    await page.getByTitle('Team', { exact: true }).click()
    await button('#iss-1').click()
    await expect(page.getByText(/owns verification.*Both drafts saved/).first()).toBeVisible()
    await expect(page.getByRole('region', { name: 'Waiting on you' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Retry work · / })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Resume verification · / })).toBeEnabled()
    await expect(button('Approve & merge')).toHaveCount(0)
    const activity = page.getByRole('log').locator('.scroll-fade-y')
    await expect(activity).toContainText('The default now returns the expected answer.')
    await page.screenshot({ path: info.outputPath('manager.png') })
    await page
      .getByRole('button', { name: /^Show activity · / })
      .first()
      .click()
    await expect(activity).toContainText('Tests passed')
    await page.setViewportSize({ width: 360, height: 790 })
    await expect(activity).toBeInViewport()
    expect(await activity.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: info.outputPath('manager-mobile.png') })
  })
  test('Team streams individual findings and an evidence loop before the goal finishes', async ({
    page,
  }, info) => {
    await page.goto('/')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.getByTitle('Board', { exact: true }).click()
    await button('New issue').click()
    await page
      .getByLabel('Issue title')
      .fill('Live loop fixture · Fix the backend API default answer')
    await button('Create issue').click()
    await expect(page.locator('.kb-card')).toContainText('ISS-1')
    await page.getByTitle('Team', { exact: true }).click()
    await button('Yes, go ahead').click()
    const activity = page.getByRole('log').locator('.scroll-fade-y')
    await expect(page.getByRole('region', { name: 'Goal activity' })).toHaveCount(0)
    await expect(activity).toContainText('The existing answer is zero.', { timeout: 16000 })
    await expect(activity).toContainText('I’ll run the full test suite')
    await expect(activity).toContainText('The test caught the wrong default')
    await expect(page.getByRole('button', { name: /^Stop work · / })).toBeEnabled()
    await page.screenshot({ path: info.outputPath('loop.png') })
    const follow = page.getByLabel('Follow teammate')
    await follow.selectOption({ index: 1 })
    await expect(activity).toContainText('The existing answer is zero.')
    await expect(activity).not.toContainText('The test caught the wrong default')
    const search = page.getByLabel('Search messages', { exact: true })
    await search.fill('The test caught the wrong default')
    await expect(activity).toContainText('The test caught the wrong default')
    await search.clear()
    await expect(activity).not.toContainText('The test caught the wrong default')
    await follow.selectOption({ index: 0 })
    await page.getByRole('button', { name: /^Show activity · / }).click()
    await page.setViewportSize({ width: 360, height: 780 })
    await expect(activity).toBeInViewport()
    const distance = () =>
      activity.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)
    await expect.poll(distance).toBeLessThan(3)
    expect(await activity.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: info.outputPath('loop-mobile.png') })
    await activity.evaluate((el) => (el.scrollTop = 0))
    await expect(page.getByRole('button', { name: /^Stop work · / })).toBeInViewport()
    await expect(button('Latest message')).toBeVisible()
    await button('Latest message').click()
    await expect.poll(distance).toBeLessThan(3)
    await page.getByRole('button', { name: /^Hide activity · / }).click()
    await expect(activity).not.toContainText('Tests passed')
    await expect(activity).toContainText('The test caught the wrong default')
    await page.route('**/api/production', (route) =>
      route.request().postDataJSON().action.type === 'read'
        ? route.abort('failed')
        : route.continue(),
    )
    await expect(page.getByText('Reconnecting…', { exact: true }).first()).toBeVisible()
    await page.unroute('**/api/production')
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(button('Approve & merge')).toBeEnabled({ timeout: 35000 })
    await expect(activity).toBeVisible()
    await expect(activity).toContainText('Code inspection')
    await page.reload()
    await page.getByTitle('Team', { exact: true }).click()
    await button('#iss-1').click()
    await expect(activity).toContainText('Use the literal value.')
    await expect(activity).toContainText('The test caught the wrong default')
    await expect(activity).toContainText('Code inspection')
    await page.screenshot({ path: info.outputPath('updates.png') })
    await page
      .getByRole('button', { name: /Resolve ISS-1.*Ready to merge/ })
      .first()
      .click()
    await expect(page.getByRole('button', { name: /^Team updates/ }).first()).toBeVisible()
  })
  test('specialists, personal ideas and project assignment survive a reload', async ({
    page,
  }, info) => {
    await page.goto('/')
    await page.getByTitle('Team', { exact: true }).click()
    const builder = page.locator('[data-profile-id="build-api"]')
    const person = (await builder.getAttribute('title'))!.slice(8)
    expect(person).not.toBe('Builder')
    await page.getByTitle('Project team').click()
    await page.getByRole('radio', { name: 'Directory' }).click()
    const control = page.getByLabel('Assignment for ' + person, { exact: true })
    await expect(page.getByText('Node.js · Python · SQL')).toBeVisible()
    await page.screenshot({ path: info.outputPath('specialists.png') })
    await control.selectOption('exclude')
    await expect(builder).toContainText('Off project')
    await page.keyboard.press('Escape')
    const field = page.getByLabel('Team message', { exact: true })
    await field.fill('Remember this idea: Try a calendar view for studio bookings.')
    await field.press('Enter')
    await expect(page.getByText('Remembered across projects', { exact: true })).toBeVisible()
    await page.reload()
    await page.getByTitle('Team', { exact: true }).click()
    await expect(builder).toContainText('Off project')
    await page.getByTitle('Project team').click()
    await page.getByRole('radio', { name: 'Directory' }).click()
    await expect(control).toHaveValue('exclude')
    await control.selectOption('include')
    await expect(builder).toHaveCount(1)
    await page.keyboard.press('Escape')
    await page.getByTitle('Knowledge', { exact: true }).click()
    await page.getByRole('button', { name: 'Project skills', exact: true }).click()
    const note = page.getByText('Try a calendar view for studio bookings.', { exact: true })
    await expect(note).toBeVisible()
    await page.screenshot({ path: info.outputPath('memory.png') })
    await page.getByRole('button', { name: /Forget Try a calendar view/ }).click()
    await expect(note).toHaveCount(0)
  })
  for (const mode of ['rejected', 'lost response'] as const)
    test(
      'chat start recovers from ' + mode + ' with a trained teammate',
      async ({ page }, info) => {
        let starts = 0
        let release!: () => void
        const pending = new Promise<void>((resolve) => {
          release = resolve
        })
        await page.route('**/api/production', async (route) => {
          const { action } = route.request().postDataJSON()
          if (action.type !== 'intake') return route.continue()
          starts++
          if (starts > 1) return route.continue()
          await pending
          if (mode === 'rejected')
            return route.fulfill({
              status: 409,
              json: { error: 'Project data changed. Refresh before continuing.' },
            })
          const response = await route.fetch()
          expect(response.ok()).toBeTruthy()
          return route.abort('failed')
        })
        await page.goto('/')
        const team = () => page.getByTitle('Team', { exact: true }).click()
        await team()
        const agent = (await page
          .locator('[data-profile-id="lead-delivery"]')
          .getAttribute('title'))!.slice(8)
        const field = page.getByLabel('Team message', { exact: true })
        const say = async (text: string) => {
          await field.fill(text)
          await field.press('Enter')
          await expect(field).toHaveText('')
        }
        await say('Teach ' + agent + ' SQLite: verify persistence after a restart')
        await expect(page.getByRole('button', { name: /Updated skills/ })).toBeVisible()
        await say('I keep seeing zero for the default answer.')
        const button = (name: string) => page.getByRole('button', { name, exact: true })
        await button('Yes, go ahead').click({ timeout: 12000 })
        try {
          await expect(button('Not now')).toBeDisabled()
          await expect(button('Retry start')).toBeDisabled()
        } finally {
          release()
        }
        if (mode === 'rejected') {
          await expect(
            page.getByRole('alert').filter({ hasText: 'Project data changed' }),
          ).toBeVisible()
          await page.screenshot({ path: info.outputPath('retry.png') })
          await page.reload()
          await team()
          await expect(button('Retry start')).toBeEnabled()
          await say('Go ahead')
        }
        await expect(button('Approve & merge')).toBeEnabled({ timeout: 35000 })
        expect(starts).toBe(mode === 'rejected' ? 2 : 1)
        await expect(page.getByText('Yes, go ahead.', { exact: true })).toHaveCount(1)
        await expect(button('Retry start')).toHaveCount(0)
      },
    )
  test('automatic board triage posts once and a natural go-ahead starts the assigned issue', async ({
    page,
  }, info) => {
    const starts: string[] = []
    const actions: ProductionRequest['action'][] = []
    page.on('request', (r) => {
      if (r.url().endsWith('/api/start')) starts.push(r.url())
      if (r.url().endsWith('/api/production') && r.postDataJSON().action.type !== 'read')
        actions.push(r.postDataJSON().action)
    })
    await page.goto('/')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.getByTitle('Board', { exact: true }).click()
    await button('New issue').click()
    await page.getByLabel('Issue title').fill('Fix the backend API default answer')
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Description', { exact: true }).fill('Return 42 instead of zero.')
    await dialog.getByRole('button', { name: 'Create issue' }).click()
    await expect(page.locator('.kb-card')).toContainText('ISS-1')
    const team = () => page.getByTitle('Team', { exact: true }).click()
    await team()
    const card = page.locator('[data-work-link="ISS-1"]')
    const name = async (id: string) =>
      (await page.locator('[data-profile-id="' + id + '"]').getAttribute('title'))!.slice(8)
    const manager = await name('lead-delivery')
    const builder = await name('build-api')
    await expect(card).toContainText(builder)
    await expect(page.locator('article').filter({ hasText: 'Board triage' })).toContainText(manager)
    await page.evaluate('window.__factoryFlushWrites()')
    await page.reload()
    await team()
    await expect(card).toHaveCount(1)
    await expect(button('Yes, go ahead')).toBeEnabled()
    expect(starts).toEqual([])
    expect(actions).toEqual([])
    await page.screenshot({ path: info.outputPath('triage.png') })
    await page.setViewportSize({ width: 360, height: 800 })
    await page.screenshot({ path: info.outputPath('triage-mobile.png') })
    await page.setViewportSize({ width: 1440, height: 900 })
    const field = page.getByLabel('Team message', { exact: true })
    await field.fill('Go ahead')
    await field.press('Enter')
    await expect.poll(() => actions.length).toBe(1)
    expect(actions[0]).toMatchObject({
      type: 'intake',
      boardIssue: 'ISS-1',
      boardSnapshot: { assignee: 'build-api' },
    })
    await expect(button('Approve & merge')).toBeEnabled({ timeout: 30000 })
    expect(actions).toHaveLength(1)
    await page.screenshot({ path: info.outputPath('triage-review.png') })
    await page.getByTitle('Board', { exact: true }).click()
    await expect(page.locator('.kb-card')).toHaveCount(1)
    await expect(page.getByLabel('Linked goal')).toBeVisible()
  })

  test('a changed issue holds approval until an explicit revision is verified and reopened', async ({
    page,
  }, info) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const actions: ProductionRequest['action'][] = []
    page.on('request', (r) => {
      if (r.url().endsWith('/api/production') && r.postDataJSON().action.type !== 'read')
        actions.push(r.postDataJSON().action)
    })
    await page.goto('/')
    await page.getByTitle('Board', { exact: true }).click()
    await button('New issue').click()
    const dialog = page.getByRole('dialog')
    const title = dialog.getByLabel('Issue title')
    await title.fill('Fix the default answer.')
    await dialog.getByLabel('Description', { exact: true }).fill('The answer should be 42.')
    await dialog.getByRole('button', { name: 'Create issue' }).click()
    await page.getByText('Fix the default answer.', { exact: true }).click()
    await button('Discuss in Team').click()
    const field = page.getByLabel('Team message', { exact: true })
    await expect(field).toContainText('ISS-1')
    expect(actions).toEqual([])
    await field.press('Enter')
    await expect(page.locator('[data-work-link="ISS-1"]').first()).toContainText(
      'Fix the default answer.',
    )
    await button('Yes, go ahead').click({ timeout: 15000 })
    const approve = button('Approve & merge')
    await expect(approve).toBeEnabled({ timeout: 30000 })
    expect(actions[0]).toMatchObject({ type: 'intake', boardIssue: 'ISS-1' })
    await page.getByTitle('Board', { exact: true }).click()
    await page.getByText('Fix the default answer.', { exact: true }).click()
    const updated = 'Return the default answer as an integer.'
    await title.fill(updated)
    await button('Save changes').click()
    await expect(dialog).toHaveCount(0)
    await page.getByTitle('Team', { exact: true }).click()
    await expect(approve).toBeDisabled()
    await button('Request changes').click()
    await expect(page.getByText('Updated brief · ' + updated)).toBeVisible()
    await page.screenshot({ path: info.outputPath('updated-brief.png') })
    await button('Send changes').click()
    await expect(approve).toHaveCount(0)
    expect(actions[1]).toMatchObject({
      type: 'steer',
      revisedBrief: { title: updated, description: 'The answer should be 42.' },
    })
    await expect(approve).toBeEnabled({ timeout: 30000 })
    await approve.click()
    await expect(page.getByText(/Merged .* into local main/)).toBeVisible()
    await page.reload()
    await page.getByTitle('Board', { exact: true }).click()
    await expect(
      page.locator('.kb-lane').filter({ hasText: 'Done' }).getByText(updated),
    ).toBeVisible()
    await expect(page.locator('.kb-card').filter({ hasText: 'ISS-1' })).toHaveCount(1)
  })
  test('concurrent Team confirmations survive reload alongside a single writer', async ({
    page,
    request,
    baseURL,
  }, info) => {
    const headers = { Origin: baseURL!, 'X-Factory': '1' }
    const writer = { access: 'workspace-write', effort: 'medium', prompt: 'Hold fixture writer' }
    const launch = () => request.post('/api/start', { headers, data: writer })
    const held = await launch()
    expect(held.ok()).toBe(true)
    const { id } = await held.json()
    const field = page.getByLabel('Team message', { exact: true })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const team = () => page.getByTitle('Team', { exact: true }).click()
    const send = async (message: string) => {
      await field.fill(message)
      await field.press('Enter')
    }
    const confirm = async (message: string) => {
      await send(message)
      const admission = page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/production') &&
          r.request().postDataJSON().action.type === 'intake',
      )
      await button('Yes, go ahead').click({ timeout: 15000 })
      const response = await admission
      if (!response.ok()) throw Error((await response.json()).error)
      await expect(button('Retry start')).toHaveCount(0)
      await expect(page.getByRole('button', { name: /^Stop work · / })).toBeEnabled()
    }
    let data: ProductionState | undefined
    page.on('response', async (response) => {
      if (response.url().endsWith('/api/production') && response.ok()) {
        const next = await response.json()
        if (!data || next.revision >= data.revision) data = next
      }
    })
    await page.goto('/')
    await team()
    await confirm('Hang fixture. Fix the default value.')
    await page.locator('[data-profile-id="build"]').click()
    await confirm('Fix the answer in a second comparison.')
    await expect.poll(() => data?.tickets.length).toBe(2)
    await page.reload()
    await team()
    await page
      .locator('.team-channels button')
      .filter({ hasText: /^general/ })
      .click()
    await expect(page.getByRole('button', { name: /^Stop work · / })).toBeEnabled()
    await expect.poll(() => data?.landing.queue.length, { timeout: 45000 }).toBe(1)
    expect(data?.tickets.some((t) => t.approval)).toBe(false)
    expect(await (await launch()).text()).toContain('Workspace is busy')
    await page.setViewportSize({ width: 390, height: 800 })
    await field.fill('Also add tests for the Resume fixture.')
    await expect(button('Update brief')).toBeEnabled()
    await page.screenshot({ path: info.outputPath('peer-running.png') })
    await field.press('Enter')
    await expect.poll(() => data?.landing.queue.length, { timeout: 45000 }).toBe(2)
    expect(new Set(data?.landing.queue.map((entry) => entry.id)).size).toBe(2)
    expect(
      data?.tickets.every(
        (t) =>
          t.phase === 'queued' &&
          !!t.approval === (t.id === data?.landing.queue[0].id) &&
          t.productReview?.verdict === 'passed',
      ),
    ).toBe(true)
    expect(data?.tickets.filter((t) => t.approval)).toHaveLength(1)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.screenshot({ path: info.outputPath('queued.png') })
    expect((await request.post('/api/stop', { headers, data: { id } })).ok()).toBe(true)
  })

  test('steering drafts follow repeated switches and keyboard controls stay on their own goal', async ({
    page,
  }) => {
    const field = page.getByLabel('Team message', { exact: true })
    const stop = page.getByRole('button', { name: /^Stop work · / })
    const resume = page.getByRole('button', { name: /^Resume work · / })
    const update = page.getByRole('button', { name: 'Update brief', exact: true })
    const general = page.locator('.team-channels button').filter({ hasText: /^general/ })
    const dm = page.locator('[data-profile-id="build"]')
    async function start(message: string) {
      await field.fill(message)
      await field.press('Enter')
      await page
        .getByRole('button', { name: 'Yes, go ahead', exact: true })
        .click({ timeout: 15000 })
      await expect(stop).toBeEnabled()
    }
    await page.goto('/')
    await page.getByTitle('Team', { exact: true }).click()
    await start('Hang fixture. Fix the default value.')
    const first = await stop.getAttribute('aria-label')
    const a = 'Add regression tests for the API.'
    const b = 'Keep the frontend behavior unchanged.'
    await field.fill(a)
    await expect(update).toBeEnabled()
    await dm.click()
    await start('Hang fixture. Fix the answer in another comparison.')
    await expect(stop).not.toHaveAttribute('aria-label', first!)
    await field.fill(b)
    await expect(update).toBeEnabled()
    await general.click()
    await expect(field).toHaveText(a)
    await expect(update).toBeEnabled()
    await expect(stop).toHaveAttribute('aria-label', first!)
    await dm.click()
    await expect(field).toHaveText(b)
    await expect(update).toBeEnabled()
    await stop.press('Enter')
    await expect(resume).toBeFocused()
    await resume.press('Enter')
    await expect(stop).toBeFocused()
    await expect(page.getByText(/This goal changed/)).toBeVisible()
    await field.press('Enter')
    await expect(field).toHaveText(b)
    await page.getByRole('button', { name: /^Use for / }).click()
    await expect(update).toBeEnabled()
    await general.click()
    await expect(field).toHaveText(a)
    await expect(update).toBeEnabled()
  })

  test('a peer window temporarily withdraws sign-off without losing the request for changes', async ({
    page,
    context,
    baseURL,
  }) => {
    async function launch(client: typeof page, message: string, dm = false) {
      await client.goto(baseURL!)
      await client.getByTitle('Team', { exact: true }).click()
      if (dm) await client.locator('[data-profile-id="build"]').click()
      const field = client.getByLabel('Team message', { exact: true })
      await field.fill(message)
      await field.press('Enter')
      await client
        .getByRole('button', { name: 'Yes, go ahead', exact: true })
        .click({ timeout: 15000 })
    }
    await launch(page, 'Fix the default answer.')
    await page
      .getByRole('button', { name: 'Request changes', exact: true })
      .click({ timeout: 45000 })
    const draft = page.getByLabel('What should we change?')
    const body = 'Include the empty response in the regression.'
    await draft.fill(body)
    const peer = await context.newPage()
    await launch(peer, 'Hang fixture. Fix the default in a second comparison.', true)
    const stop = peer.getByRole('button', { name: /^Stop work · / })
    await expect(stop).toBeEnabled()
    await page.bringToFront()
    await expect(draft).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Approve & merge' })).toHaveCount(0)
    await peer.bringToFront()
    await stop.click()
    await expect(peer.getByRole('button', { name: /^Resume work · / })).toBeEnabled()
    await page.bringToFront()
    await expect(draft).toHaveValue(body)
  })

  test('turn a channel conversation into a scoped goal only after confirming the work', async ({
    page,
  }) => {
    const actions: ProductionRequest['action'][] = []
    page.on('request', (r) => {
      if (r.url().endsWith('/api/production') && r.postDataJSON().action.type === 'intake')
        actions.push(r.postDataJSON().action)
    })
    await page.goto('/')
    const team = () => page.getByTitle('Team', { exact: true }).click()
    await team()
    const field = page.getByLabel('Team message', { exact: true })
    const answers = page.locator('[data-chat-receipt^="discussion-"]')
    const send = async (text: string) => {
      await field.fill(text)
      await field.press('Enter')
      await expect(field).toHaveText('')
    }
    await send('Keep the answer an integer. Nothing else.')
    await expect(answers).toHaveCount(1)
    await send('Use 42 instead of zero. Nothing else.')
    await expect(answers).toHaveCount(2)
    await page.evaluate('window.__factoryFlushWrites()')
    await page.reload()
    await team()
    await send('Let’s build that as a goal.')
    await expect(
      page
        .getByRole('group', { name: 'Goal proposal' })
        .getByRole('button', { name: 'Yes, go ahead' }),
    ).toBeEnabled()
    await expect(answers.last()).toContainText(
      'Keep the answer an integer and return 42 instead of zero',
    )
    expect(actions).toHaveLength(0)
    await send('Let’s build that!')
    await expect.poll(() => actions.length).toBe(1)
    expect(actions[0]).toMatchObject({
      type: 'intake',
      start: 'compare',
      conversational: true,
      claim: expect.stringContaining('Keep the answer an integer and return 42 instead of zero'),
    })
    await expect(page.getByRole('button', { name: /Approve.*merge/i })).toBeVisible({
      timeout: 45000,
    })
    expect(actions).toHaveLength(1)
    await page.getByRole('button', { name: 'Link work', exact: true }).click()
    const picker = page.getByRole('dialog', { name: 'Link work' })
    await picker.getByLabel('Find work').fill('Goal')
    await picker.getByRole('button').filter({ hasText: 'GOAL-' }).first().click()
    await expect(field).toContainText('GOAL-')
    await page.locator('.team-post').click()
    const card = page.locator('[data-work-link^="GOAL-"]').last()
    await expect(card).toBeVisible()
    await card.getByRole('button').first().click()
    await expect(page.getByRole('button', { name: 'Copy goal link' })).toBeVisible()
    expect(actions).toHaveLength(1)
  })
  for (const destination of ['channel', 'DM', 'thread'] as const)
    test(
      'Confirm a proposal in a ' + destination + ' and keep delivery in chat',
      async ({ page }, info) => {
        const actions: ProductionRequest['action'][] = []
        const chats: string[] = []
        page.on('request', (r) => {
          if (r.url().endsWith('/api/start')) chats.push(r.postDataJSON().access)
          if (r.url().endsWith('/api/production')) {
            const action = r.postDataJSON().action
            if (action.type !== 'read') actions.push(action)
          }
        })
        const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
        const field = page.getByLabel('Team message', { exact: true })
        await page.goto('/')
        if (destination === 'channel') {
          await page.getByTitle('Knowledge', { exact: true }).click()
          await click('Project skills')
          await page
            .getByLabel('Design principles', { exact: true })
            .fill('Preserve the public API.')
          await page.getByLabel('Project goals', { exact: true }).fill('Return the correct answer.')
          await page
            .getByLabel('Empirical research', { exact: true })
            .fill('Run all existing tests.\nnode --test')
          await click('Save skills')
          await expect(page.getByText('Configured', { exact: true })).toBeVisible()
        }
        const initial = destination === 'channel' ? ['skills'] : []
        await page.getByTitle('Team', { exact: true }).click()
        if (destination === 'DM') await page.locator('[data-profile-id="build"]').click()
        if (destination === 'thread') {
          await field.fill('The arithmetic looks off')
          await click('Post')
          await page
            .locator('article')
            .filter({ hasText: 'The arithmetic looks off' })
            .getByTitle('Reply to thread')
            .first()
            .click()
        }
        const request =
          destination === 'channel'
            ? 'Ask fixture. The answer is still zero.'
            : 'I keep seeing zero for the default answer.'
        await field.fill(request)
        await field.press('Enter')
        const offer = page.getByRole('group', { name: 'Goal proposal' })
        await expect(offer.getByRole('button', { name: 'Yes, go ahead' })).toBeEnabled({
          timeout: 15000,
        })
        expect(actions.map((a) => a.type)).toEqual(initial)
        expect(chats).toEqual(['read-only'])
        await page.screenshot({ path: info.outputPath('offer.png') })
        if (destination === 'thread') {
          await field.fill('Not now')
          await field.press('Enter')
          await expect(offer).toHaveCount(0)
          await expect(field).toHaveText('')
          expect(chats).toHaveLength(1)
          expect(actions).toHaveLength(initial.length)
          return
        }
        if (destination === 'DM') {
          await page.setViewportSize({ width: 320, height: 740 })
          await page.screenshot({ path: info.outputPath('proposal-mobile.png') })
          await click('Yes, go ahead')
        } else {
          await field.fill('Yes, please!')
          await field.press('Enter')
        }
        await expect.poll(() => actions.length).toBe(initial.length + 1)
        expect(actions.at(-1)).toMatchObject({
          type: 'intake',
          start: 'compare',
          conversational: true,
          verify: 'node --test',
        })
        expect(chats).toHaveLength(1)
        await expect(page.getByText(/^Replying to /)).toHaveCount(0)
        if (destination === 'channel') {
          await expect(page.getByRole('button', { name: 'Reply & resume' })).toBeVisible({
            timeout: 15000,
          })
          await page.screenshot({ path: info.outputPath('question.png') })
          await page.reload()
          await click('Team inbox')
          await page
            .locator('.inbox-subject')
            .filter({ hasText: 'Fix the default answer' })
            .first()
            .click()
          await expect(page.getByRole('button', { name: 'Reply & resume' })).toBeVisible()
          await field.fill('Use whole numbers.')
          await field.press('Enter')
          await expect.poll(() => actions.length).toBe(3)
          expect(actions[2]).toMatchObject({
            type: 'answer',
            answer: 'Use whole numbers.',
            question: 'Should results be rounded?',
          })
          await expect(field).toHaveText('')
        }
        await expect(
          page.getByRole('button', { name: /Fix the default answer.*Ready to merge/ }).last(),
        ).toBeVisible({ timeout: 30000 })
        await page.screenshot({ path: info.outputPath('complete.png') })
        expect(chats).toHaveLength(1)
        expect(actions.map((a) => a.type)).toEqual(
          destination === 'DM' ? ['intake'] : ['skills', 'intake', 'answer'],
        )
        const approve = page.getByRole('button', { name: 'Approve & merge' })
        await expect(approve).toBeVisible()
        if (destination === 'DM')
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toEqual(true)
        await approve.click()
        await expect(
          page.getByRole('button', { name: /Fix the default answer.*Landed/ }).last(),
        ).toBeVisible()
        expect(actions.at(-1)?.type).toBe('approve')
      },
    )
  for (const step of ['steer', 'stop', 'answer'] as const)
    test('A managed request can ' + step + ' in Team', async ({ page }, info) => {
      const actions: ProductionRequest['action'][] = []
      page.on('request', (req) => {
        if (!req.url().endsWith('/api/production')) return
        const { action } = req.postDataJSON()
        if (action.type !== 'read') actions.push(action)
      })
      await page.goto('/')
      await page.getByTitle('Team', { exact: true }).click()
      const field = page.getByLabel('Team message', { exact: true })
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      await field.fill(
        step === 'steer'
          ? 'Hang fixture. Fix the default value.'
          : 'Options fixture. Fix the default value.',
      )
      await field.press('Enter')
      await button('Yes, go ahead').click({ timeout: 15000 })
      if (step === 'steer') {
        await expect(page.getByRole('button', { name: /^Stop work · / })).toBeVisible()
        await field.fill('Also add tests for the Resume fixture.')
        await expect(button('Update brief')).toBeEnabled()
        await field.press('Enter')
        await expect(field).toHaveText('')
        await expect(button('Approve & merge')).toBeVisible({ timeout: 30000 })
        await page.screenshot({ path: info.outputPath('managed.png') })
        await field.fill('Please keep the API unchanged.')
        await expect(button('Send changes')).toBeVisible()
        await field.press('Enter')
        await expect(button('Approve & merge')).toHaveCount(0)
        await expect(button('Approve & merge')).toBeVisible({ timeout: 30000 })
        const first = actions[1],
          second = actions[2]
        expect(first).toMatchObject({
          type: 'steer',
          changes: 'Also add tests for the Resume fixture.',
        })
        expect(second).toMatchObject({ type: 'steer', commit: expect.any(String) })
        await expect(page.getByText(/Please keep the API unchanged\.$/)).toBeVisible()
      } else {
        const option = page.getByRole('radio', { name: 'Use integers' })
        await expect(option).toBeVisible({ timeout: 15000 })
        await page.screenshot({ path: info.outputPath('questionnaire.png') })
        if (step === 'stop') {
          await field.fill('Stop')
          await field.press('Enter')
          await expect.poll(() => actions.map((a) => a.type)).toEqual(['intake', 'cancel'])
          await expect(page.getByText('Stopped at your request.')).toBeVisible()
          return
        }
        await option.click()
        await expect(field).toContainText('Use integers')
        expect(actions).toHaveLength(1)
        await field.press('Enter')
        await expect(button('Approve & merge')).toBeVisible({ timeout: 30000 })
        expect(actions[1]).toMatchObject({ type: 'answer', answer: 'Use integers' })
      }
      await button('Approve & merge').click()
      await expect(page.getByText(/Merged .* into local main/)).toBeVisible()
      await page.reload()
      await page.getByTitle('Team', { exact: true }).click()
      await expect(page.getByText(/Merged .* into local main/)).toBeVisible()
    })
  test('Team context survives inline setup, reload, search and return to the original message', async ({
    page,
  }, info) => {
    await page.goto('/')
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    await page.getByTitle('Team', { exact: true }).click()
    await page.getByLabel('Team message').fill('The answer is zero on a clean checkout.')
    await click('Post')
    await click('Plan goal')
    await expect(page.getByTitle('Send to production')).toHaveCount(0)
    await page.getByRole('button', { name: 'Delivery options' }).click()
    await click('Compare builds')
    await page.getByLabel('Goal title').fill('Restore the default answer')
    await page.getByLabel('Desired result').fill('Always return the same answer.')
    await page.getByLabel('Success criteria').fill('The answer is 42.')
    await page.getByLabel('Design principles', { exact: true }).fill('Keep the public API stable.')
    await click('Save skills')
    await expect(page.getByText('Keep the public API stable.', { exact: true })).toBeVisible()
    await page.getByLabel('Project goals', { exact: true }).fill('Do not break callers.')
    await page.getByLabel('Empirical research', { exact: true }).fill('Verify with node tests.')
    await click('Save skills')
    await expect(page.getByLabel('Goal title')).toHaveValue('Restore the default answer')
    await page.getByLabel('Verification command').fill('node --test')
    await expect(page.getByRole('button', { name: 'Save comparison' })).toBeEnabled()
    await page.screenshot({ path: info.outputPath('team-setup.png') })
    await click('Save comparison')
    await expect(page.getByRole('heading', { name: 'Restore the default answer' })).toBeVisible()
    await page.reload()
    await page.getByTitle('Activity', { exact: true }).click()
    await page.getByLabel('Search Activity').fill('Restore the default')
    await page.getByText('Added to backlog · Restore the default answer').click()
    await page.getByRole('button', { name: /Open source thread/ }).click()
    const back = page
      .getByRole('button', { name: /Restore the default answer.*Ready for research/ })
      .last()
    await expect(back).toBeVisible()
    await page.screenshot({ path: info.outputPath('team-link.png') })
    await back.click()
    await expect(page.getByRole('heading', { name: 'Restore the default answer' })).toBeVisible()
    await page.keyboard.press('Control+k')
    await page.getByPlaceholder('Search sessions and pages…').fill('clean checkout')
    await page.getByRole('option', { name: 'Restore the default answer' }).click()
    await expect(page.getByRole('button', { name: 'Run two prototypes' })).toBeVisible()
    const result = await new AxeBuilder({ page }).include('.goals').analyze()
    expect(result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
  })
  test('Goals persists interviews and runs the fixture through prototype review, landing checks and improvement', async ({
    page,
  }, info) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    await page.goto('/')
    await page.getByTitle('Goals', { exact: true }).click()
    await expect(page).toHaveTitle('Goals · Software Factory')
    await expect(page.getByTitle('Production', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Set up project skills' })).toBeVisible()
    await page.screenshot({ path: info.outputPath('goals.png') })
    await page.getByRole('button', { name: 'Set up project skills' }).click()
    await expect(page.getByLabel('Design principles', { exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath('interview.png') })
    await page.getByLabel('Design principles', { exact: true }).fill('Prefer simple answers.')
    await page.getByRole('button', { name: 'Save skills' }).click()
    await expect(page.getByText('Prefer simple answers.')).toBeVisible()
    await page.reload()
    await page.getByTitle('Knowledge', { exact: true }).click()
    await page.getByRole('button', { name: 'Project skills' }).click()
    await expect(page.getByText('Prefer simple answers.')).toBeVisible()
    await page.getByLabel('Project goals', { exact: true }).fill('Return 42 every time.')
    await page.getByLabel('Empirical research', { exact: true }).fill('Measure with node tests.')
    await page.getByRole('button', { name: 'Save skills' }).click()
    await expect(page.getByText('Configured', { exact: true })).toBeVisible()
    const view = page
    const click = (name: string) =>
      view.getByRole('button', { name, exact: true }).click({ timeout: 15000 })
    for (const [name, body] of [
      ['design-principles', 'Prefer simple answers.'],
      ['project-goals', 'Return 42 every time.'],
      ['empirical-research', 'Measure with node tests.'],
    ]) {
      const saved = page.waitForEvent('download')
      await view.getByRole('link', { name: 'Download ' + name + '.md' }).press('Enter')
      const file = await saved
      expect(file.suggestedFilename()).toBe(name + '.md')
      expect(readFileSync(await file.path(), 'utf8')).toContain(body)
    }
    await page.screenshot({ path: info.outputPath('skills.png') })
    await click('Audit agent rules')
    await page.getByText('Project context', { exact: false }).first().click()
    await expect(view.getByLabel('Source', { exact: true })).toHaveValue('AGENTS.md')
    await expect(view.getByText('Mutation 1 <description>')).toBeVisible()
    await expect(view.getByText('Mutation 5 <description>')).toBeVisible()
    await view.getByLabel('Verification command').fill('node --test')
    const submitted = page.waitForRequest(
      (req) => req.url().endsWith('/api/production') && req.postDataJSON().action.type === 'intake',
    )
    await click('Save comparison')
    const audit = (await submitted).postDataJSON().action
    expect(audit.audit).toBe(true)
    expect(audit).not.toHaveProperty('budget')
    await expect(view.getByRole('heading', { name: 'Audit agent rules' })).toBeVisible()
    await expect(view.getByText('Mutation 5 <description>')).toBeVisible()
    await page.screenshot({ path: info.outputPath('audit.png') })
    await click('Reject')
    await expect(view.locator('.prod-kicker')).toHaveText('Rejected')
    await click('New goal')
    await expect(page.getByRole('button', { name: 'Compare builds' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(view.locator('.goal-composer').getByText('Mutation 1 <description>')).toHaveCount(
      0,
    )
    await expect(view.getByText(/pinned Git commit/)).toBeVisible()
    await view.getByLabel('Goal title', { exact: true }).fill('Fix arithmetic')
    await view.getByLabel('Desired result', { exact: true }).fill('Return 42 instead of zero.')
    await view.getByLabel('Success criteria').fill('The answer test passes.')
    await view.locator('summary').filter({ hasText: 'Project context' }).click()
    await view.getByLabel('Source', { exact: true }).fill('Team #1')
    await view.locator('summary').filter({ hasText: 'Project context' }).click()
    await view.getByLabel('Verification command').fill('node --test')
    await view.getByRole('checkbox', { name: 'Set a time budget' }).press('Space')
    await view.getByLabel('Workload name').fill('cold-start')
    await view.getByLabel('Maximum median (ms)').fill('0')
    await expect(view.getByRole('button', { name: 'Save comparison' })).toBeDisabled()
    await view.getByLabel('Maximum median (ms)').fill('2000')
    const timed = page.waitForRequest(
      (req) => req.url().endsWith('/api/production') && req.postDataJSON().action.type === 'intake',
    )
    await click('Save comparison')
    expect((await timed).postDataJSON().action.budget).toEqual({ name: 'cold-start', maxMs: 2000 })
    // Wait for the saved ticket before checking its authorization. The
    // outgoing comparison form also has a checkbox for timing.
    const runPrototypes = view.getByRole('button', { name: 'Run two prototypes', exact: true })
    await expect(runPrototypes).toBeVisible()
    await view.locator('.proof-decision').getByRole('checkbox').check()
    await expect(runPrototypes).toBeEnabled()
    const manual = page.waitForRequest(
      (req) =>
        req.url().endsWith('/api/production') && req.postDataJSON().action.type === 'research',
    )
    await click('Run two prototypes')
    expect((await manual).postDataJSON().action).not.toHaveProperty('continueBuild')
    await page.getByTitle('Factory floor', { exact: true }).click()
    await expect(page.locator('.focus-content').getByText('Fix arithmetic')).toBeVisible({
      timeout: 20000,
    })
    await expect(page.getByTitle('Inspect workload by phase')).toContainText('1 needs attention')
    await expect(page.locator('.floor.ready')).toBeVisible({ timeout: 15000 })
    await page.screenshot({ path: info.outputPath('floor.png') })
    await page.getByTitle('Zoom into Code review').click()
    await page.getByRole('button', { name: 'View work', exact: true }).click()
    await expect(page.locator('.phase-picker')).toContainText('Fix arithmetic')
    await click('Open goal')
    await expect(page.getByRole('heading', { name: 'Fix arithmetic' })).toBeVisible()
    await page.getByTitle('Needs review', { exact: true }).click()
    const decisions = page.getByRole('region', { name: 'Project decisions' })
    await expect(decisions.getByText('Fix arithmetic')).toBeVisible()
    await page.screenshot({ path: info.outputPath('inbox.png') })
    await decisions.getByText('Fix arithmetic').click()
    await view.getByText('Lead plan and baseline').click()
    await expect(view.getByText('cat answer.cjs · exit 0')).toBeVisible({ timeout: 15000 })
    const baseline = view.getByText('Baseline test · node --test · exit 1')
    await baseline.press('Enter')
    await expect(
      view.locator('details[open]>pre').filter({ hasText: 'FACTORY_MS cold-start' }),
    ).toBeVisible()
    await baseline.press('Enter')
    await view.getByText('Round 1 · Candidate B report', { exact: true }).click()
    await expect(
      view
        .locator('details[open]')
        .filter({ hasText: 'Candidate B report' })
        .getByText('The answer is now 42.', { exact: true }),
    ).toBeVisible()
    const prototype = view.getByRole('table', { name: /Prototype review/ })
    await expect(prototype.locator('.prod-reading')).toHaveCount(7)
    await view.getByText('Lead plan and baseline').click()
    await view.getByText('Round 1 · Candidate B report', { exact: true }).click()
    await view.locator('.goal-proof h3').scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('research.png') })
    await view.getByRole('checkbox').check()
    await click('Formalize and build')
    const build = view.getByRole('table', { name: /Build review/ })
    await expect(build.locator('.prod-reading')).toHaveCount(7, { timeout: 20000 })
    await page.setViewportSize({ width: 390, height: 780 })
    await build.scrollIntoViewIfNeeded()
    expect(
      await view.locator('.goal-work').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
    await page.screenshot({ path: info.outputPath('timing-mobile.png') })
    await page.setViewportSize({ width: 1440, height: 900 })
    await click('Open landing queue')
    await click('Prepare batch')
    await expect(view.getByText('Windows', { exact: true })).toBeVisible()
    await expect(view.getByText('Waiting', { exact: true })).toHaveCount(3)
    await page.screenshot({ path: info.outputPath('landing.png') })
    await view.getByText('Setup and test requirements').click()
    await expect(view.getByText('node check.mjs -- node --test', { exact: true })).toBeVisible()
    await expect(view.getByText('FACTORY_MS cold-start 1934.1')).toBeVisible()
    await view.getByText('Add platform receipt').click()
    await view.getByLabel('Platform receipt').fill('not json')
    await view.getByRole('checkbox').check()
    await click('Record result')
    await expect(view.getByText(/Paste the complete JSON/)).toBeVisible()
    await view.getByLabel('Platform receipt').fill('')
    await expect(view.getByRole('checkbox')).not.toBeChecked()
    await page.screenshot({ path: info.outputPath('receipt.png') })
    await page.getByTitle('Knowledge', { exact: true }).click()
    await click('Skill trials')
    await click('New trial')
    await view.getByLabel('What went wrong?').fill('Arithmetic noise')
    await view.getByLabel('Proposed skill').fill('Use numeric literals.')
    await view.getByLabel('Task 1').fill('Return the correct answer.')
    await view.getByLabel('Check 1').fill('node --test')
    await view.getByRole('checkbox').check()
    await click('Run blind trial')
    await click('Adopt winning edit')
    await click('Review now')
    const report = view.getByRole('article', { name: 'Weekly review' })
    await expect(report.getByText('No repeated failures across tickets.')).toBeVisible()
    await expect(
      report.locator('dl > div').filter({ hasText: 'Edits adopted' }).locator('dd'),
    ).toHaveText('1')
    await report.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('weekly-review.png') })
    await click('Project skills')
    await expect(view.getByText('Use numeric literals.')).toBeVisible()
    expect(errors).toEqual([])
  })
})

test('simulated comparisons preserve cancel, retry, review and queue choices on narrow screens', async ({
  page,
}, info) => {
  const state: ProductionState = {
    revision: 0,
    skills: {
      'design-principles': 'Preserve local edits.',
      'project-goals': 'Never lose an edit.',
      'empirical-research': 'Compare two clients.',
    },
    tickets: [],
    trials: [],
    landing: createLanding(),
    history: [],
  }
  const head = () => 'a'.repeat(40)
  await page.route('**/api/models', (route) =>
    route.fulfill({
      json: ['first', 'second', 'third', 'fourth'].map((id) => ({ id, efforts: ['medium'] })),
    }),
  )
  await page.route('**/api/production', (route) => {
    const { action, revision } = route.request().postDataJSON() as ProductionRequest
    if (action.type !== 'read') {
      expect(revision).toBe(state.revision)
      const item = state.tickets[0]
      if (action.type === 'cancel') interrupt(state, item, 'cancel', 'Stopped by operator')
      else if (action.type === 'prepare') {
        // Receipts are simulated. Exercise only presentation of the final command.
        state.landing = { ...state.landing, phase: 'ready', tip: 'b'.repeat(40), passed: [item.id] }
      } else dispatch(state, action, '', head)
      if (action.type === 'intake') expect(action).not.toHaveProperty('audit')
      if (action.type === 'research') expect(action).toMatchObject({ continueBuild: true })
      if (action.type === 'retry' && !item.previous && item.phase !== 'returned') {
        item.phase = 'decision'
        item.plan = 'Reproduce the lost write.'
        item.observation = { command: 'node --test', exit: 1 }
        item.research = {
          verdict: 'winner',
          winner: 1,
          assessment: 'No lost writes.',
          rounds: 1,
          patch: 'Prototype B',
          evidence: [],
        }
      }
      if (action.type === 'build') {
        item.phase = 'choice'
        item.result = {
          ...item.research!,
          verdict: 'tie',
          patch: '',
          winner: null,
          alternatives: ['Build A', 'Build B'],
        }
      }
      state.revision++
    }
    return route.fulfill({ json: state })
  })
  await page.goto('/')
  await page.getByTitle('Goals', { exact: true }).click()
  const view = page
  const button = (name: string) => view.getByRole('button', { name, exact: true })
  await button('New goal').click()
  await button('Delivery options').click()
  await page.locator('.goal-composer').getByRole('button', { name: 'Compare builds' }).click()
  await view.getByLabel('Goal title', { exact: true }).fill('Preserve drafts')
  await view.getByLabel('Desired result', { exact: true }).fill('Edits made during save are lost.')
  await view.getByLabel('Success criteria').fill('Every saved edit reopens.')
  await view.locator('summary').filter({ hasText: 'Project context' }).click()
  await view.getByLabel('Source', { exact: true }).fill('Team · engineering')
  await view.locator('summary').filter({ hasText: 'Project context' }).click()
  await view.getByLabel('Verification command').fill('ls')
  await expect(button('Save comparison')).toBeDisabled()
  await view.getByLabel('Verification command').fill('node --test')
  await expect(button('Save comparison')).toBeEnabled()
  const toggle = view.getByRole('checkbox', { name: 'Set a time budget' })
  await toggle.check()
  await view.getByLabel('Workload name').fill('Invalid')
  await view.getByLabel('Maximum median (ms)').fill('100')
  await expect(button('Save comparison')).toBeDisabled()
  await toggle.uncheck()
  await expect(button('Save comparison')).toBeEnabled()
  await button('Team workflow').press('Enter')
  await button('Compare builds').press('Enter')
  await expect(view.getByLabel('Verification command')).toHaveValue('node --test')
  await expect(page.getByLabel('Goal title')).toBeVisible()
  await expect(page.getByLabel('Desired result')).toBeVisible()
  await expect(page.getByLabel('Success criteria')).toBeVisible()
  await page.screenshot({ path: info.outputPath('composer.png') })
  await page.setViewportSize({ width: 390, height: 780 })
  await page.screenshot({ path: info.outputPath('mobile.png') })
  expect(
    await view.locator('.goal-composer').evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true)
  await button('Save comparison').click()
  await button('Research and build').click()
  await expect(view.getByRole('checkbox')).not.toBeChecked()
  await view.getByRole('checkbox').check()
  await button('Research and build').click()
  await button('Cancel run').click()
  await expect(view.getByText('Stopped by operator')).toBeVisible()
  await view.getByRole('checkbox').check()
  await button('Retry').click()
  await view.getByText('Lead plan and baseline').click()
  await expect(view.getByText('Reproduce the lost write.')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 660 })
  expect(await page.locator('.goals').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('decision.png') })
  await page.setViewportSize({ width: 390, height: 780 })
  await view.getByRole('checkbox').check()
  await button('Formalize and build').click()
  await expect(button('Queue B')).toBeVisible()
  await view.locator('.goal-proof h3').scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('choice.png') })
  await button('Queue B').click()
  await button('Open landing queue').click()
  await expect(button('Prepare batch')).toBeVisible()
  expect(state.landing.queue[0].patch).toBe('Build B')
  let held = true
  let release!: () => void
  const paused = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/board', async (route) => {
    await paused
    return route.fulfill({
      json: {
        board: {
          revision: held ? 54 : 55,
          issues: [
            {
              id: 'ISS-1',
              ticket: state.tickets[0].id,
              blocked: held ? 'Await customer decision' : undefined,
              column: 'review',
              title: 'Preserve drafts',
            },
          ],
          epics: [],
          sprints: [],
        },
      },
    })
  })
  await button('Prepare batch').click()
  await expect(page.getByText(/Checking the board before merging/)).toBeVisible()
  await expect(page.getByText(/git merge --ff-only/)).toHaveCount(0)
  await expect(button('Verify manual merge')).toHaveCount(0)
  release()
  await expect(page.getByText(/Clear the blocker on ISS-1/)).toBeVisible()
  await expect(page.getByText(/git merge --ff-only/)).toHaveCount(0)
  await expect(button('Verify manual merge')).toHaveCount(0)
  held = false
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText(/git merge --ff-only/)).toBeVisible()
  await expect(button('Verify manual merge')).toBeEnabled()
  state.writerActive = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText(/Wait for workspace edits/)).toBeVisible()
  await expect(page.getByText(/git merge --ff-only/)).toHaveCount(0)
  await expect(button('Verify manual merge')).toHaveCount(0)
  state.writerActive = false
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText(/git merge --ff-only/)).toBeVisible()
  await button('Cancel batch').click()
  await expect(button('Retry batch')).toBeVisible()
  await view.getByText('Discard queued changes').click()
  await button('Discard queue').click()
  await expect(view.getByText('No changes waiting to land.')).toBeVisible()
  await page.getByRole('button', { name: /Switch goal/ }).click()
  await page
    .getByRole('navigation', { name: 'Goals', exact: true })
    .getByRole('button', { name: /Preserve drafts/ })
    .click()
  await expect(view.getByText(/Retry opens a new correction/)).toBeVisible()
  await button('Retry').click()
  await expect(view.getByRole('checkbox')).not.toBeChecked()
  expect(state.tickets).toHaveLength(1)
  await page.screenshot({ path: info.outputPath('returned.png') })
  await view.getByRole('checkbox').check()
  await button('Retry').click()
  await expect(button('Cancel run')).toBeVisible()
  expect(state.tickets[0].previous).toBe(state.tickets[1].id)
})

test('simulated weekly review opens the affected ticket and can decline an edit without adopting it', async ({
  page,
  baseURL,
}, info) => {
  const models = ['first', 'second', 'third', 'fourth']
  const skills = {
    'design-principles': 'Preserve edits.',
    'project-goals': 'No data loss.',
    'empirical-research': 'Compare saved drafts.',
  }
  const at = Date.now()
  const base = 'a'.repeat(40)
  const tasks = [{ task: 'Preserve the draft', verify: 'node --test' }]
  const state: ProductionState = {
    revision: 0,
    skills,
    landing: createLanding(),
    history: [],
    tickets: ['Save edits', 'Reopen drafts'].map((title, i) => ({
      id: String(i),
      title,
      phase: 'failed',
      models,
      base,
      source: 'Team',
      sources: ['Team'],
      goal: 'No data loss.',
      principle: 'Preserve edits.',
      claim: title,
      verify: 'node --test',
    })),
    trials: [0, 1].map((i) => ({
      id: crypto.randomUUID(),
      base,
      skills,
      skill: 'design-principles',
      proposed: 'Preserve every edit.',
      reason: i ? 'Stalled write' : 'Missing edit',
      models,
      phase: i ? 'discarded' : 'won',
      tasks,
      results: [
        {
          verdict: 'winner',
          winner: i ? 0 : 1,
          assessment: 'The first save preserved the draft.',
          rounds: 1,
          patch: '',
          evidence: [],
        },
      ],
    })),
    review: {
      from: at - 7 * 86400000,
      at,
      tickets: 2,
      landed: 0,
      returned: 1,
      adopted: 0,
      discarded: 1,
      recurring: [
        { name: 'draft restores', verify: 'node --test', count: 2, ticketIds: ['0', '1'] },
      ],
    },
  }
  await page.route('**/api/production', (route) => {
    const { action, revision } = route.request().postDataJSON() as ProductionRequest
    if (action.type !== 'read') {
      expect(revision).toBe(state.revision)
      expect(action.type).toBe('discard')
      dispatch(state, action, '', () => base)
      state.revision++
    }
    return route.fulfill({ json: state })
  })
  const saved = await page.request.post('/api/state', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: { key: 'tasks', value: initialTasks },
  })
  expect(saved.ok()).toBeTruthy()
  await page.goto('/')
  await page.getByTitle('Needs review', { exact: true }).click()
  const inbox = page.getByRole('region', { name: 'Project decisions' })
  const session = page.getByText('Fix navbar overflow', { exact: true }).first()
  await expect(session).toBeVisible()
  await expect(inbox.getByRole('button')).toHaveCount(3)
  await page.screenshot({ path: info.outputPath('mixed-inbox.png') })
  await page
    .getByRole('group', { name: 'Quick filters' })
    .getByRole('button', { name: /Decisions/ })
    .click()
  await expect(session).not.toBeVisible()
  await page.getByLabel('Search sessions', { exact: true }).fill('Missing edit')
  await expect(inbox.getByRole('button')).toHaveCount(1)
  await inbox.getByText('Missing edit').click()
  const view = page
  const button = (name: string) => view.getByRole('button', { name, exact: true })
  await page.setViewportSize({ width: 390, height: 780 })
  await expect(view.getByText('draft restores · 2 tickets')).toBeVisible()
  await expect(view.getByText(/Edit did not win/)).toBeVisible()
  await page.screenshot({ path: info.outputPath('weekly-mobile.png') })
  expect(
    await view.locator('.project-rules').evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true)
  await button('Reopen drafts').press('Enter')
  await expect(view.getByRole('heading', { name: 'Reopen drafts' })).toBeVisible()
  await expect(button('Reject')).toBeVisible()
  await page.setViewportSize({ width: 1200, height: 810 })
  await page.getByTitle('Knowledge', { exact: true }).click()
  await button('Skill trials').click()
  await button('Discard edit').press('Enter')
  await expect(view.getByText(/Winning edit declined/)).toBeVisible()
  await expect(button('Adopt winning edit')).toHaveCount(0)
  expect(state.skills['design-principles']).toBe('Preserve edits.')
})

test('a completed session links to its comparison without launching another model', async ({
  page,
}) => {
  const state: ProductionState = {
    revision: 0,
    skills: {
      'design-principles': 'Prefer the exact result.',
      'project-goals': 'Keep refunds correct.',
      'empirical-research': 'Check fixed examples.',
    },
    tickets: [],
    trials: [],
    history: [],
    landing: createLanding(),
  }
  await page.route('**/api/production', (route) => {
    const { action } = route.request().postDataJSON() as ProductionRequest
    if (action.type !== 'read') {
      expect(action.type).toBe('intake')
      dispatch(state, action, '', () => 'a'.repeat(40))
      state.revision++
    }
    return route.fulfill({ json: state })
  })
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Carry fixture answer')
  await page.getByLabel('Instructions', { exact: true }).fill('Check refund rounding')
  await page.getByText('Run with Codex', { exact: true }).click()
  await expect(page.locator('.inspector')).toContainText('Completed')
  await page.route('**/api/models', (route) =>
    route.fulfill({
      json: ['first', 'second', 'third', 'fourth'].map((id) => ({ id, efforts: ['medium'] })),
    }),
  )
  await page.getByLabel('Session actions').click()
  await page.getByText('Plan goal from session').click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Compare builds' }).click()
  await expect(page.getByLabel('Desired result')).toHaveValue('Check refund rounding')
  await page.getByLabel('Success criteria').fill('Refunds round correctly')
  await page.getByLabel('Verification command').fill('node --test')
  await page.getByRole('button', { name: 'Save comparison' }).click()
  await page.getByRole('button', { name: /Open SF-/ }).click()
  await page.getByLabel('Session actions').click()
  await page.getByText('Open goal · Carry fixture answer').click()
  await expect(page.getByRole('heading', { name: 'Carry fixture answer' })).toBeVisible()
  expect(state.tickets[0].phase).toBe('backlog')
})
