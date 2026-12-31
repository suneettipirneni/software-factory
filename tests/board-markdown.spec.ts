import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'

test('ticket Markdown is safe and editable after saving and reopening', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const fetches: string[] = []
  await page.route('https://untrusted.invalid/**', (route) => {
    fetches.push(route.request().url())
    return route.abort()
  })
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name: string) => dialog.getByRole('button', { name, exact: true })
  const field = (name: string) => dialog.getByLabel(name, { exact: true })
  const bar = (name: string) => dialog.getByRole('group', { name }).getByRole('button')
  const body = field('Description')
  const preview = dialog.getByRole('region', { name: 'Description preview' })
  await page.getByTitle('Board', { exact: true }).click()
  await page.getByRole('button', { name: 'New issue' }).click()
  await field('Issue title').fill('Handle missing prices')
  const raw = [
    '## Checkout',
    '',
    'Use ~~shipping~~ **pickup**.  ',
    'Keep the [reference](https://example.org/spec).',
    '',
    '- [x] Reproduce',
    '- [ ] Add a regression test',
    '',
    '| Quantity | Cost |',
    '| --- | --- |',
    '| 0 | $0 |',
    '',
    '```ts',
    'const total = subtotal([{ quantity: 0, price: 499 }])',
    '```',
    '',
    '[bad](javascript:alert(1)) ![diagram](https://untrusted.invalid/chart)',
    '<img src="https://untrusted.invalid/raw" onerror="alert(1)">',
    '',
    '    indented code  ',
  ].join('\n')
  await body.fill(raw)
  await bar('Description mode').filter({ hasText: 'Preview' }).click()
  await expect(preview.getByRole('heading', { name: 'Checkout' })).toBeVisible()
  await expect(preview.locator('del')).toHaveText('shipping')
  await expect(preview.locator('strong')).toHaveText('pickup')
  await expect(preview.locator('pre code').first()).toContainText('subtotal')
  await expect(preview.getByRole('cell', { name: '$0' })).toBeVisible()
  await expect(preview.getByRole('checkbox', { name: 'Completed task' })).toBeChecked()
  await expect(preview.getByRole('checkbox', { name: 'Open task' })).not.toBeChecked()
  await expect(preview.getByRole('link', { name: 'reference' })).toHaveAttribute(
    'href',
    'https://example.org/spec',
  )
  await expect(preview.locator('img,script,a[href^="javascript:"]')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('preview.png') })
  await button('Create issue').click()
  const card = page.getByRole('button', { name: /Handle missing prices/ })
  await expect(card).toBeVisible()
  await page.reload()
  if (!(await page.getByRole('region', { name: 'Issue board' }).isVisible()))
    await page.getByTitle('Board', { exact: true }).click()
  await card.click()
  await expect(preview.locator('del')).toHaveText('shipping')
  await field('Comment').fill('**QA** passed')
  await button('Post comment').click()
  await expect(dialog.locator('.kb-activity .ticket-markdown strong')).toHaveText('QA')
  await page.setViewportSize({ width: 320, height: 740 })
  await page.screenshot({ path: info.outputPath('mobile.png') })
  expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await bar('Description mode').filter({ hasText: 'Write' }).click()
  await expect(body).toHaveValue(raw)
  await bar('Description mode').filter({ hasText: 'Preview' }).click()
  await preview.getByRole('checkbox', { name: 'Open task' }).click()
  await expect(preview.getByRole('checkbox', { name: 'Completed task' })).toHaveCount(2)
  await bar('Description mode').filter({ hasText: 'Write' }).click()
  await expect(body).toHaveValue(raw.replace('[ ] Add', '[x] Add'))
  await body.fill('Check quantities')
  await body.selectText()
  await dialog
    .getByRole('group', { name: 'Description formatting' })
    .getByRole('button', { name: 'Bold' })
    .click()
  await expect(body).toHaveValue('**Check quantities**')
  await button('Save changes').click()
  await card.click()
  await expect(preview.locator('strong')).toHaveText('Check quantities')
  expect(fetches).toEqual([])
  expect(errors).toEqual([])
})

test('sprints and epics use the same editor and retain their formatted descriptions', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Board', { exact: true }).click()
  await page.getByRole('button', { name: 'Planning' }).click()
  const dialog = page.getByRole('dialog')
  const button = (name: string) => dialog.getByRole('button', { name, exact: true })
  for (const [add, kind, label, title] of [
    ['Plan sprint', 'sprint', 'Sprint goal', 'Checkout polish'],
    ['New epic', 'epic', 'Description', 'Flexible checkout'],
  ]) {
    await button(add).click()
    await dialog.getByRole('textbox', { name: /^(Epic|Sprint) name$/ }).fill(title)
    const field = dialog.getByLabel(label, { exact: true })
    await field.fill('**First**')
    await button('Create ' + kind).click()
    const item = dialog.locator('.kb-plan-item').filter({ hasText: title })
    await expect(item.locator('strong')).toHaveText('First')
    await button('Edit ' + title).click()
    await expect(field).toHaveValue('**First**')
    await field.fill('- [x] Updated')
    await button('Preview').click()
    await button('Save changes').click()
    await expect(item.getByRole('checkbox')).toBeChecked()
  }
})
