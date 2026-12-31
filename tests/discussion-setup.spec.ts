import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import { join } from 'node:path'

test('discussion overrides stay with the chosen speaker, apply to one exchange and fit mobile', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page.getByLabel('Team message').fill('Review the checkout change')
  const start = page.getByText('Start discussion', { exact: true })
  await start.click()
  const dialog = page.getByRole('dialog')
  const pick = async (label: string, value: string) => {
    await dialog.getByLabel(label, { exact: true }).click()
    await page.getByRole('option', { name: value, exact: true }).click()
  }
  const configure = dialog.getByRole('button', { name: 'Configure Reviewer' })
  await configure.click()
  await expect(dialog.getByText('Start read-only discussion')).toBeDisabled()
  await expect(dialog.getByLabel('Swap speakers')).toBeDisabled()
  await expect(dialog.getByRole('combobox', { name: 'Codex model' })).toBeVisible()
  await pick('Codex model', 'fixture-codex')
  await pick('Reasoning effort', 'high')
  await expect(configure).toContainText('fixture-codex · high')
  await expect(configure).toHaveAccessibleName(/Configure Reviewer.*fixture-codex · high/)
  const evidence = process.env.FACTORY_EVIDENCE
  if (evidence) await page.screenshot({ path: join(evidence, 'discussion-options.png') })
  await dialog.getByText('Apply to discussion').click()
  await dialog.getByLabel('Swap speakers').click()
  await expect(dialog.getByLabel('First speaker')).toContainText('Reviewer')
  await pick('Turn limit', '2')
  await configure.click()
  await page.setViewportSize({ width: 320, height: 710 })
  await expect(dialog.getByRole('combobox', { name: 'Codex model' })).toBeVisible()
  await dialog.getByText('Apply to discussion').scrollIntoViewIfNeeded()
  expect(
    await dialog.evaluate((el) =>
      [
        el,
        ...el.querySelectorAll(
          '.discussion-setup,.discussion-setup>div,.discussion-order,.runtime-fields',
        ),
      ].every((node) => node.scrollWidth <= node.clientWidth + 1),
    ),
  ).toBe(true)
  if (evidence) await page.screenshot({ path: join(evidence, 'discussion-mobile.png') })
  await dialog.getByText('Cancel', { exact: true }).click()
  await expect(configure).toContainText('fixture-codex · high')
  await page.setViewportSize({ width: 1440, height: 900 })
  const starts: Array<{ model?: string; effort?: string }> = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.postDataJSON())
  })
  await dialog.getByText('Run 2 read-only turns').click()
  await expect(page.getByText('Discussion finished after 2 turns', { exact: false })).toBeVisible({
    timeout: 15000,
  })
  expect(starts).toHaveLength(2)
  expect(starts[0]).toMatchObject({ model: 'fixture-codex', effort: 'high' })
  expect(starts[1].model).toBeUndefined()
  await start.click()
  await expect(configure).not.toContainText('fixture-codex')
  await expect(configure).toBeVisible()
})

test('a failed model lookup allows validated manual settings and reset before launch', async ({
  page,
}) => {
  await page.route('**/api/models', (route) =>
    route.fulfill({ status: 503, json: { error: 'Offline' } }),
  )
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page.getByLabel('Team message').fill('Compare the rollout options')
  await page.getByText('Start discussion', { exact: true }).click()
  const dialog = page.getByRole('dialog')
  const configure = dialog.getByRole('button', { name: 'Configure Builder' })
  const initial = await configure.textContent()
  await configure.click()
  await expect(dialog.getByText(/Models unavailable/)).toBeVisible()
  const model = dialog.getByRole('textbox', { name: 'Codex model' })
  await model.fill('invalid model name')
  const apply = dialog.getByText('Apply to discussion')
  await expect(apply).toBeDisabled()
  await expect(dialog.getByRole('alert')).toContainText('valid model ID')
  await model.fill('custom-model')
  await apply.click()
  await expect(configure).toContainText('custom-model')
  await configure.click()
  await dialog.getByText('Reset', { exact: true }).click()
  await expect(configure).toHaveText(initial!)
  await expect(dialog.getByText('Start read-only discussion')).toBeEnabled()
})
