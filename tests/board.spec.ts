import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'

test('plan, move and discuss issues in a project board', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const field = (label: string) => dialog.getByLabel(label, { exact: true })
  const board = page.getByRole('region', { name: 'Issue board' })
  await page.getByTitle('Board', { exact: true }).click()
  await expect(board.getByText('Plan your first issue')).toBeVisible()
  await page.screenshot({ path: info.outputPath('empty.png') })
  await button('Planning').click()
  await button('New epic').click()
  await field('Epic name').fill('Studio attendance')
  await button('Create epic').click()
  await button('Plan sprint').click()
  await field('Sprint name').fill('Sprint 1')
  await field('Sprint goal').fill('Ship the guest counter')
  await button('Create sprint').click()
  await button('Start sprint').click()
  await expect(button('Finish sprint')).toBeVisible()
  await page.keyboard.press('Escape')
  await button('New issue').click()
  await field('Issue title').fill('Handle a full studio')
  await field('Description').fill('Disable Add guest when the room reaches capacity.')
  await field('Type').selectOption('story')
  await field('Assignee').selectOption({ index: 1 })
  await field('Sprint').selectOption({ index: 1 })
  await field('Epic').selectOption({ index: 1 })
  await field('Priority').selectOption('high')
  await field('Points').fill('3')
  await field('Blocker').fill('Confirm guest limit')
  await field('Status').selectOption('done')
  await expect(dialog.getByRole('button', { name: 'Create issue' })).toBeDisabled()
  await field('Status').selectOption('ready')
  await dialog.getByRole('button', { name: 'Create issue' }).click()
  const card = board.getByRole('button', { name: /Handle a full studio/ })
  await expect(card).toBeVisible()
  await card.dragTo(board.getByRole('region', { name: 'In progress' }))
  await expect(
    board.getByRole('region', { name: 'In progress' }).getByText('Handle a full studio'),
  ).toBeVisible()
  await card.click()
  await field('Comment').fill('Maximum confirmed at 120 guests.')
  await button('Post comment').click()
  await expect(dialog.getByText(/Maximum confirmed/)).toBeVisible()
  await field('Blocker').fill('')
  await field('Status').selectOption('review')
  await page.screenshot({ path: info.outputPath('editing.png') })
  await button('Save changes').click()
  await expect(
    board.getByRole('region', { name: 'In review' }).getByText('Handle a full studio'),
  ).toBeVisible()
  for (const [index, title] of [
    'Export attendance as CSV',
    'Track members separately',
    'Keep the guest count after refresh',
    'Check keyboard controls',
    'Prevent negative counts',
  ].entries()) {
    await button('New issue').click()
    await field('Issue title').fill(title)
    await field('Type').selectOption(index === 4 ? 'bug' : 'task')
    await field('Status').selectOption(['backlog', 'ready', 'doing', 'ready', 'done'][index])
    await field('Assignee').selectOption({ index: index + 1 })
    await field('Priority').selectOption(['low', 'medium', 'high', 'urgent', 'medium'][index])
    if (index === 3) await field('Blocker').fill('Waiting for focus order')
    await dialog.getByRole('button', { name: 'Create issue' }).click()
    await expect(board.getByText(title)).toBeVisible()
  }
  await page.screenshot({ path: info.outputPath('board.png') })
  await button('Filters').click()
  await page.getByLabel('Epic', { exact: true }).selectOption({ index: 1 })
  await page.keyboard.press('Escape')
  await expect(board.getByText('Export attendance as CSV')).toHaveCount(0)
  await button('Clear filters').click()
  await page.setViewportSize({ width: 320, height: 740 })
  await page.screenshot({ path: info.outputPath('board-mobile.png') })
  await card.click()
  await expect(field('Comment')).toBeVisible()
  await page.screenshot({ path: info.outputPath('issue-mobile.png') })
  expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await page.keyboard.press('Escape')
  await button('Planning').click()
  await button('Finish sprint').click()
  await button('Cancel').click()
  await button('Finish sprint').click()
  await button('Confirm finish').click()
  await expect(dialog.getByText('closed')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(
    board.getByRole('region', { name: 'Backlog' }).getByText('Handle a full studio'),
  ).toBeVisible()
  await card.click()
  await button('Discuss in Team').click()
  await expect(board).toHaveCount(0)
  await expect(page.getByLabel('Team message', { exact: true })).toContainText(
    'Handle a full studio',
  )
  expect(errors).toEqual([])
})

test('a second editor cannot overwrite new work while reviewing an older draft', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await page.getByTitle('Board', { exact: true }).click()
  await page.getByRole('button', { name: 'New issue' }).click()
  await page.getByLabel('Issue title').fill('Verify profile export')
  await page.getByRole('dialog').getByRole('button', { name: 'Create issue' }).click()
  await page.getByText('Verify profile export').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Issue title').fill('My unsaved title')
  const second = await context.newPage()
  await second.goto('/')
  await second.getByTitle('Board', { exact: true }).click()
  await second.getByText('Verify profile export').click()
  await second.getByLabel('Issue title').fill('Check PDF profile export')
  await second.getByRole('button', { name: 'Save changes' }).click()
  await expect(second.getByText('Check PDF profile export')).toBeVisible()
  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(dialog.getByRole('button', { name: 'Reload issue' })).toBeVisible({ timeout: 9000 })
  await expect(dialog.getByLabel('Issue title')).toHaveValue('My unsaved title')
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Reload issue' }).click()
  await expect(dialog.getByLabel('Issue title')).toHaveValue('Check PDF profile export')
  await dialog.getByLabel('Comment', { exact: true }).fill('Unsaved review note')
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'Keep editing' }).click()
  await expect(dialog.getByLabel('Comment', { exact: true })).toHaveValue('Unsaved review note')
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'Discard' }).click()
  await expect(dialog).toHaveCount(0)
})

test('a simulated linked issue follows delivery and cannot be dragged or reassigned to a non-builder', async ({
  page,
}) => {
  const issue = {
    id: 'ISS-1',
    title: 'Deliver report',
    description: '',
    kind: 'task',
    priority: 'medium',
    column: 'review',
    ticket: 'linked',
    deliveryBlock: 'Waiting for your sign-off',
    history: [],
  }
  let edits = 0
  await page.route('**/api/board', async (route) => {
    if (route.request().postDataJSON().action.type !== 'read') edits++
    await route.fulfill({
      json: { board: { issues: [issue], sprints: [], epics: [], revision: 1 } },
    })
  })
  await page.goto('/')
  await page.getByTitle('Board', { exact: true }).click()
  const card = page.getByRole('button', { name: /Deliver report/ })
  await expect(card).toHaveAttribute('draggable', 'false')
  await expect(card).toContainText('Waiting for your sign-off')
  await card.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Status', { exact: true })).toBeDisabled()
  await expect(dialog.getByLabel('Assignee', { exact: true })).not.toContainText('Delivery manager')
  await expect(dialog.getByRole('button', { name: 'Open goal' })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  expect(edits).toBe(0)
})
