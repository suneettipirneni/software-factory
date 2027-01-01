import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
import type { Goal } from '../shared/loops'

test.use({ withRecording: true, withArtifact: true })

for (const surface of ['Team', 'Goals', 'Review'])
  test(surface + ' sends a timestamped correction once after a lost response', async ({ page }) => {
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    await page.goto('/')
    await page.getByTitle('Goals', { exact: true }).click()
    await click('New goal')
    await page.getByLabel('Goal title').fill('Verify cart boundaries on video')
    await page.getByLabel('Desired result').fill('Inspect the empty state')
    await page.getByLabel('Success criteria').fill('Price is correct\nEmpty cart works')
    await page.getByRole('button', { name: 'Delivery options' }).click()
    await expect(page.getByLabel('Team pipeline')).toHaveText('Automatic review')
    await page.getByRole('switch', { name: 'Review visual proof' }).click()
    await page.getByLabel('Maximum cycles').click()
    await page.getByRole('option', { name: '3', exact: true }).click()
    await click('Start goal')
    await expect(page.getByRole('button', { name: 'Review delivery', exact: true })).toBeVisible({
      timeout: 32000,
    })
    const pending = page
      .getByRole('region', { name: 'Waiting on you' })
      .getByRole('button', { name: /Check visual proof/ })
    const crew = page.getByRole('region', { name: 'Cycle sessions' })
    if (surface === 'Team') {
      await page.getByTitle('Team', { exact: true }).click()
      await pending.click()
    } else if (surface === 'Goals') {
      await crew.getByRole('button', { name: /artifacts?/ }).click()
    } else await click('Review delivery')
    const scope =
      surface === 'Team'
        ? page.locator('.team-message[data-jump=true]')
        : surface === 'Goals'
          ? crew
          : page.locator('.delivery')
    await scope.getByRole('button', { name: /cart.webm/ }).click()
    const video = page.getByRole('dialog').locator('video')
    await video.evaluate(async (el: HTMLVideoElement) => {
      el.muted = true
      await el.play()
      el.pause()
      el.currentTime = 0.125
    })
    await click('Request changes')
    const form = page.getByRole('dialog', { name: 'Demo feedback' })
    await expect(form).toContainText('00:00.125')
    await expect(form).toContainText('Cycle 3 of 3')
    await expect(form).toContainText('Read only')
    await expect(form.getByRole('button', { name: 'Send to Builder' })).toBeDisabled()
    await form.getByRole('textbox').fill('Discard me')
    await form.getByRole('button', { name: 'Cancel' }).click()
    await expect(video).toBeVisible()
    await click('Request changes')
    const feedback = 'After Clear, show an empty cart before updating the price.'
    await expect(form.getByRole('textbox')).toHaveValue('')
    await form.getByRole('textbox').fill(feedback)
    await page.keyboard.press('ArrowLeft')
    await expect(form).toBeVisible()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({
        path: process.env.FACTORY_EVIDENCE + '/demo-feedback-' + surface + '.png',
      })
    let sent = 0
    await page.route('**/api/goals', async (route) => {
      if (route.request().postDataJSON().action !== 'revise-delivery') return route.continue()
      sent++
      if (surface === 'Goals' && sent === 1)
        return route.fulfill({ status: 400, json: { error: 'Unable to dispatch' } })
      const response = await route.fetch()
      if (!response.ok()) return route.fulfill({ response })
      await route.abort()
    })
    const reviewed = () =>
      page.waitForResponse(async (r) => {
        if (!r.url().endsWith('/api/goals') || !r.ok()) return false
        const [g] = await r.json()
        return g?.cycle === 3 && g.status === 'review'
      })
    let result = surface === 'Goals' ? undefined : reviewed()
    await form.getByRole('button', { name: 'Send to Builder' }).click()
    if (surface === 'Goals') {
      await expect(page.getByText(/Revision unconfirmed/).first()).toBeVisible()
      await page.reload()
      await page.getByTitle('Goals', { exact: true }).click()
      const handoff = page.getByRole('region', { name: 'Revision handoff' })
      await expect(handoff).toContainText(feedback)
      await expect(handoff).toContainText('00:00.125')
      result = reviewed()
      await click('Start revision')
    }
    await expect(page.locator('.media-lightbox')).toHaveCount(0)
    await expect(pending).toHaveCount(0)
    const [goal]: Goal[] = await (await result!).json()
    expect(sent).toBe(surface === 'Goals' ? 2 : 1)
    expect(goal.guides).toHaveLength(1)
    expect(goal.feedback[0]).toContain('00:00.125')
    expect(goal.feedback[0]).not.toContain('Discard me')
    expect(goal.steps.slice(-5).map((s) => s.role)).toEqual([
      'Builder',
      'Tester',
      'Tester',
      'Tester',
      'Reviewer',
    ])
    for (const step of goal.steps.slice(-5)) expect(step.prompt).toContain(feedback)
    expect(goal.steps.at(-1)?.criteria?.map((c) => c.state)).toEqual(['pass', 'pass', 'pass'])
    if (surface === 'Goals') {
      const evidence = page.getByRole('region', { name: 'Acceptance evidence' })
      await evidence.getByRole('button', { name: /Verify all changes requested/ }).click()
      await expect(evidence).toContainText(feedback)
      const replay = evidence.getByRole('button', { name: /cart.webm.*00:00.125/ })
      await replay.scrollIntoViewIfNeeded()
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/correction-evidence.png' })
      await replay.click()
      await expect
        .poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime))
        .toBeCloseTo(0.125, 2)
      await page.keyboard.press('Escape')
      await click('Review delivery')
      await click('Checks & evidence · 3/3')
      await expect(page.locator('.delivery .check-row').last()).toContainText(feedback)
      await page
        .locator('.delivery')
        .getByRole('button', { name: /cart.webm.*Revised empty cart/ })
        .click()
      await video.evaluate(async (el: HTMLVideoElement) => {
        el.muted = true
        await el.play()
        el.pause()
      })
      await click('3 checks passed')
      const checks = page.locator('[data-slot=popover-content]')
      await expect(checks).toContainText(feedback)
      await expect(checks).toContainText('00:00.125')
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/revised-demo.png' })
      await page.keyboard.press('Escape')
      await click('Verify demo & approve locally')
      await expect(video).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'View delivery record' }).first()).toBeVisible()
    }
    if (surface === 'Team') {
      await expect(pending).toBeVisible()
      await pending.click()
      const moment = page.getByRole('button', { name: /cart.webm.*00:00.125/ })
      await moment.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/demo-note-replay.png' })
      await moment.click()
      await expect
        .poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime))
        .toBeCloseTo(0.125, 2)
      await expect(page.getByRole('button', { name: 'Verify demo & approve locally' })).toHaveCount(
        0,
      )
    }
  })
