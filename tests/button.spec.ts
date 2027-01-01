import { expect, type Locator, type Page } from '@playwright/test'
import { test } from './fixtures/workspace'

async function capture(page: Page, name: string) {
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/button-' + name + '.png' })
}

const fill = (button: Locator) => button.evaluate((el) => getComputedStyle(el).backgroundColor)

test('keyboard and pointer states survive a Radix trigger and a portaled dialog', async ({
  page,
}) => {
  await page.goto('/')
  const action = (name: string) => page.getByRole('button', { name, exact: true })
  const goal = action('New goal')
  await expect(goal).toBeVisible()
  await capture(page, 'toolbar')
  const resting = await fill(goal)
  await goal.hover()
  const hover = await fill(goal)
  expect(hover).not.toBe(resting)
  await page.mouse.down()
  expect(await fill(goal)).not.toBe(hover)
  await page.mouse.move(0, 0)
  await page.mouse.up()
  await expect(goal).toHaveCSS('background-color', resting)

  await action('New session').focus()
  await page.keyboard.press('Tab')
  await expect(goal).toBeFocused()
  await expect(goal).toHaveCSS('outline-style', 'solid')
  await capture(page, 'focus')
  await page.keyboard.press('Enter')
  const start = action('Start goal')
  await expect(start).toHaveCSS('background-color', resting)
  const save = action('Save draft')
  await expect(save).not.toHaveCSS('border-color', 'rgba(0, 0, 0, 0)')
  await capture(page, 'dialog')
  await save.hover()
  expect(await fill(save)).not.toBe('rgba(0, 0, 0, 0)')
  await page.setViewportSize({ width: 390, height: 844 })
  for (const button of [save, start]) await expect(button).toBeInViewport({ ratio: 1 })
  await capture(page, 'mobile')
})

test('session launch buttons reflect missing and restored input', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  const run = page.getByRole('button', { name: 'Run with Codex' })
  const queue = page.getByRole('button', { name: 'Add to queue' })
  for (const button of [run, queue]) {
    await expect(button).toBeDisabled()
    await expect(button).toHaveCSS('opacity', '0.5')
  }
  await capture(page, 'disabled')
  const title = page.getByLabel('Session title')
  await title.fill('Review existing tests')
  await page.getByLabel('Instructions', { exact: true }).fill('List missing coverage')
  for (const button of [run, queue]) {
    await expect(button).toBeEnabled()
    await expect(button).toHaveCSS('opacity', '1')
  }
  await title.clear()
  await expect(run).toBeDisabled()
})
