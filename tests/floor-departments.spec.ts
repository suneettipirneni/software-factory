import { openView } from './fixtures/openView'
import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import { departments, departmentNames } from '../src/floor/departments'

test('projection, room navigation and person focus stay aligned on the factory floor', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/')
  await openView(page, 'Factory floor')
  const floor = page.locator('.floor.ready')
  await expect(floor).toBeVisible({ timeout: 25000 })
  const camera = floor.locator('.camera')
  const labels = floor.locator('.seat-label')
  const shot = async (name: string) => {
    await page.waitForTimeout(350)
    await page.screenshot({ path: info.outputPath(name + '.png') })
  }
  await shot('home')
  const panStart = await floor.getByTitle('Zoom into Engineering').boundingBox()
  const canvas = (await floor.locator('canvas').first().boundingBox())!
  const cx = canvas.x + canvas.width * 0.5,
    cy = canvas.y + canvas.height * 0.51
  await page.mouse.move(cx, cy)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(cx + 115, cy + 30, { steps: 5 })
  await page.mouse.up({ button: 'right' })
  const left = async () =>
    Math.round((await floor.getByTitle('Zoom into Engineering').boundingBox())!.x)
  await expect.poll(left).toBeGreaterThan(panStart!.x + 50)
  await floor.getByTitle('Recenter camera').click()
  await expect.poll(left).toBe(Math.round(panStart!.x))
  for (const zone of departments) {
    const marker = floor.getByTitle('Zoom into ' + departmentNames[zone])
    const count = Number(await marker.locator('span').innerText())
    expect(count).toBeGreaterThan(0)
    await marker.click()
    await expect(floor).toHaveAttribute('data-department', zone)
    await expect(camera).toContainText('218%')
    await expect(labels).toHaveCount(Math.min(8, count))
    await shot(zone)
    const name = await labels.first().innerText()
    await labels.first().click()
    await expect(floor.getByRole('button', { name: 'Message ' + name, exact: true })).toBeVisible()
    if (zone === 'Building') await shot('specialist')
    await page.keyboard.press('Escape')
    await expect(floor.locator('.floor-profile')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(camera).toContainText('100%')
  }
  await page.setViewportSize({ width: 320, height: 760 })
  await shot('mobile')
  for (const zone of ['Planning', 'Testing', 'Review', 'Building'] as const) {
    await floor.getByTitle('Zoom into ' + departmentNames[zone]).click()
    await expect(camera).toContainText('218%')
    await expect(labels.first()).toBeVisible()
    await shot(zone === 'Building' ? 'mobile-zone' : 'mobile-' + zone)
    const blocked = await labels.evaluateAll((rows) =>
      rows
        .filter((el) => {
          const r = el.getBoundingClientRect()
          return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        })
        .map((el) => el.textContent),
    )
    expect(blocked).toEqual([])
    if (zone !== 'Building') {
      await page.keyboard.press('Escape')
      await expect(camera).toContainText('100%')
    }
  }
  await labels.first().click()
  await shot('mobile-person')
  await floor.getByRole('button', { name: 'Close teammate details' }).click()
  await floor.getByTitle('Recenter camera').click()
  await expect(camera).toContainText('100%')
  expect(errors).toEqual([])
})
