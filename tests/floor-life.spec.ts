import { openView } from './fixtures/openView'
import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
import { openLibrary } from '../src/workspace/agentProfiles'
import { staffProject } from '../shared/production/staffing'
import { createLanding } from '../server/production/lander'

// Keep the full CSS viewport while reducing raster work on software WebGL.
test.use({ deviceScaleFactor: 0.75 })

test('a running delivery brings managers to the window table, tracks focus and respects pause', async ({
  page,
}, info) => {
  test.setTimeout(220000)

  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const crew = staffProject(openLibrary(), 'build an accessible web app', [])
  const ticket = {
    id: 'office-activity',
    phase: 'building',
    title: 'Fix attendance',
    claim: 'Cap the number of guests',
    crew,
    turn: { kind: 'building', agents: crew.builders.map((p) => p.id) },
    sources: [],
    verify: 'node --test',
  }
  const state = {
    revision: 1,
    tickets: [ticket],
    trials: [],
    history: [],
    skills: {},
    landing: createLanding(),
  }
  await page.route('**/api/production', (route) => route.fulfill({ json: state }))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1160, height: 760 })
  await page.goto('/')
  await openView(page, 'Factory floor')
  const floor = page.locator('.floor.ready')
  await expect(floor).toBeVisible({ timeout: 30000 })
  await floor.getByTitle('Zoom into Management').click()
  const labels = page.locator('.floor-labels .seat-label')
  await expect(labels.first()).toHaveAttribute('data-activity', 'desk')
  await floor.getByTitle('Animate scene').press('Enter')
  const walking = labels.and(page.locator('[data-activity="outbound"]'))
  await expect.poll(() => walking.count(), { timeout: 20000 }).toBeGreaterThan(0)
  const meeting = labels.and(page.locator('[data-activity="meeting"]'))
  await expect(meeting).toHaveCount(2, { timeout: 110000 })
  await floor.getByTitle('Pause scene').press('Enter')
  await expect(floor.getByTitle('Animate scene')).toBeVisible()
  const at = await meeting.first().getAttribute('style')
  await page.waitForTimeout(250)
  await expect(meeting.first()).toHaveAttribute('style', at!)
  const name = await meeting.first().textContent()
  await page.getByTitle('Assign or inspect ' + name, { exact: true }).click()
  await expect(meeting.first()).toBeInViewport()
  await expect(floor.getByRole('button', { name: 'Message ' + name, exact: true })).toBeVisible()
  await expect(floor.locator('.camera')).toContainText('376%')
  await page.screenshot({ path: info.outputPath('window-table.png') })
  await floor.getByTitle('Recenter camera').click()
  await floor.getByTitle('Expand floor').click()
  await floor.getByTitle('Toggle labels').click()
  await page.screenshot({ path: info.outputPath('office.png') })
  await floor.getByTitle('Exit full screen').click()
  await floor.getByTitle('Toggle labels').click()
  for (const zone of ['Engineering', 'Management', 'QA lab', 'Code review']) {
    await floor.getByTitle('Zoom into ' + zone).click()
    const player = labels.and(page.locator('[data-activity="rally"]')).first()
    await expect(labels.first()).toHaveAttribute('data-activity', /.+/)
    if (await player.count()) {
      const who = await player.textContent()
      await page.getByTitle('Assign or inspect ' + who, { exact: true }).click()
      await expect(floor.locator('.camera')).toContainText('272%')
      await expect(player).toBeInViewport()
      await page.screenshot({ path: info.outputPath('rally.png') })
      break
    }
    await floor.getByTitle('Recenter camera').click()
  }
  await expect(floor.locator('.camera')).toContainText('272%')
  await floor.getByTitle('Animate scene').press('Enter')
  await expect(labels.first()).toHaveAttribute('data-activity', 'returning', { timeout: 65000 })
  await expect(labels.first()).toBeInViewport()
  await expect(labels.first()).toHaveAttribute('data-activity', 'desk', { timeout: 50000 })
  await expect(labels.first()).toBeInViewport()
  expect(errors).toEqual([])
})
