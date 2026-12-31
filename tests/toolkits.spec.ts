import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import type { Toolkit } from '../shared/production/toolkits'
import type { ProductionState } from '../shared/production/contracts'
import { createLanding } from '../server/production/lander'

test('save, reopen, edit and remove a toolkit from team memory', async ({ page }, info) => {
  await page.goto('/')
  await page.getByTitle('Knowledge', { exact: true }).click()
  await page.getByRole('button', { name: 'Project skills', exact: true }).click()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const editor = page.getByRole('dialog')
  await button('New toolkit').click()
  await expect(button('Save toolkit')).toBeDisabled()
  await editor.getByLabel('Task name').fill('Validate forms')
  await editor.getByLabel('Use in').selectOption('personal')
  await editor.getByLabel('Item 1 name').fill('zod')
  await button('Add item').click()
  await editor.getByLabel('Item 2 type').selectOption('snippet')
  await editor.getByLabel('Item 2 name').fill('Parse input')
  await editor.getByLabel('Code or command').fill('schema.safeParse(input)')
  await page.keyboard.press('Escape')
  await button('Keep editing').click()
  await expect(editor.getByLabel('Code or command')).toHaveValue('schema.safeParse(input)')
  await button('Add item').click()
  await editor.getByLabel('Item 3 type').selectOption('preference')
  await editor.getByLabel('Item 3 name').fill('Validation')
  await editor.getByLabel('What should the team do?').fill('Keep the original input visible.')
  await page.screenshot({ path: info.outputPath('edit.png') })
  await button('Save toolkit').click()
  await expect(editor).toHaveCount(0)
  await page.reload()
  await page.getByTitle('Knowledge', { exact: true }).click()
  await button('Project skills').click()
  const kit = page.locator('.toolkit').filter({ hasText: 'Validate forms' })
  await kit.locator('summary').press('Enter')
  await expect(kit).toContainText('Across projects')
  await expect(kit.locator('pre')).toHaveText('schema.safeParse(input)')
  await expect(kit).toContainText('Keep the original input visible.')
  await page.screenshot({ path: info.outputPath('saved.png') })
  await page.setViewportSize({ width: 320, height: 760 })
  await button('Edit toolkit').click()
  await expect(editor.getByLabel('Use in')).toBeDisabled()
  await editor.getByLabel('Task name').fill('Validate checkout')
  await page.screenshot({ path: info.outputPath('edit-mobile.png') })
  expect(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button('Save toolkit').click()
  await expect(editor).toHaveCount(0)
  const renamed = page.locator('.toolkit').filter({ hasText: 'Validate checkout' })
  await expect(renamed).toBeVisible()
  await page.screenshot({ path: info.outputPath('saved-mobile.png') })
  await renamed.getByRole('button', { name: 'Edit toolkit' }).click()
  await button('Delete toolkit').click()
  await button('Keep editing').click()
  await button('Delete toolkit').click()
  await button('Delete toolkit').click()
  await expect(renamed).toHaveCount(0)
})

test('simulated learned suggestions are read-only and stale edits can be recovered as copies', async ({
  page,
}, info) => {
  const kit: Toolkit = {
    id: crypto.randomUUID(),
    name: 'API routes',
    scope: 'personal',
    revision: 1,
    items: [{ name: 'express', kind: 'package', value: 'HTTP endpoints' }],
  }
  const learned: Toolkit = {
    ...kit,
    id: 'learned-api',
    name: 'Node services',
    learned: { landings: 4, projects: 2 },
  }
  const state: ProductionState = {
    revision: 0,
    skills: { 'project-goals': '', 'empirical-research': '', 'design-principles': '' },
    trials: [],
    tickets: [],
    history: [],
    landing: createLanding(),
    experience: {
      toolkits: [kit, learned],
      stacks: [],
      stack: [],
      preferences: [],
      tools: [],
      flows: [],
      landed: 4,
    },
  }
  let saves = 0
  await page.route('**/api/production', (route) => {
    const { action } = route.request().postDataJSON()
    if (action.type === 'saveToolkit') {
      saves++
      if (saves === 1) {
        expect(action.kit.revision).toBe(1)
        kit.revision++
        state.revision++
        return route.fulfill({ status: 409, json: { error: 'Toolkit changed elsewhere.' } })
      }
      expect(action.kit.id).toBeUndefined()
      expect(action.kit.name).toBe('REST routes (copy)')
      state.experience!.toolkits!.push({ ...action.kit, id: crypto.randomUUID(), revision: 1 })
      state.revision++
    }
    return route.fulfill({ json: state })
  })
  await page.goto('/')
  await page.getByTitle('Knowledge', { exact: true }).click()
  await page.getByRole('button', { name: 'Project skills', exact: true }).click()
  const suggestion = page.locator('.toolkit').filter({ hasText: 'Node services' })
  await suggestion.locator('summary').click()
  await expect(suggestion).toContainText('4 merges in 2 projects')
  await expect(suggestion.getByRole('button', { name: 'Edit toolkit' })).toHaveCount(0)
  await suggestion.getByRole('button', { name: 'Make a copy' }).click()
  const editor = page.getByRole('dialog')
  await expect(editor.getByLabel('Item 1 name')).toHaveValue('express')
  await page.keyboard.press('Escape')
  const existing = page.locator('.toolkit').filter({ hasText: 'API routes' })
  await existing.locator('summary').click()
  await existing.getByRole('button', { name: 'Edit toolkit' }).click()
  await editor.getByLabel('Task name').fill('REST routes')
  const save = editor.getByRole('button', { name: 'Save toolkit' })
  await save.click()
  await expect(editor.getByRole('alert')).toBeVisible()
  await editor.getByRole('button', { name: 'Refresh' }).click()
  await expect(save).toBeDisabled()
  await expect(editor.getByLabel('Task name')).toHaveValue('REST routes')
  await page.screenshot({ path: info.outputPath('conflict.png') })
  await editor.getByRole('button', { name: 'Make a copy' }).click()
  await save.click()
  await expect(editor).toHaveCount(0)
  await expect(page.getByText('REST routes (copy)', { exact: true })).toBeVisible()
  expect(saves).toBe(2)
})

test('project feedback stays editable after a rejected correction and moves only on request', async ({
  page,
}, info) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const message = page.getByLabel('Team message', { exact: true })
  await message.fill('This feels too crowded')
  await message.press('Enter')
  await expect(page.getByText('Remembered in this project', { exact: true })).toBeVisible()
  await page.getByTitle('Knowledge', { exact: true }).click()
  await page.getByRole('button', { name: 'Project skills', exact: true }).click()
  await page.getByRole('button', { name: 'Edit feedback This feels too crowded' }).click()
  const correction = page.getByLabel('Correct feedback')
  const promote = page.getByLabel('Use across projects')
  await expect(promote).not.toBeChecked()
  await correction.fill('Keep extra spacing around labels.')
  let reject = true
  await page.route('**/api/production', (route) => {
    const { action } = route.request().postDataJSON()
    if (action.type === 'correctFeedback') {
      expect(action.previous).toBe('This feels too crowded')
      expect(action.scope).toBe(reject ? 'project' : 'personal')
      if (reject) {
        reject = false
        return route.fulfill({ status: 409, json: { error: 'Update unconfirmed' } })
      }
    }
    return route.continue()
  })
  const save = page.getByRole('button', { name: 'Save feedback' })
  await save.click()
  await expect(page.getByRole('region', { name: 'Team memory' }).getByRole('alert')).toBeVisible()
  await expect(correction).toHaveValue('Keep extra spacing around labels.')
  await promote.check()
  await page.screenshot({ path: info.outputPath('feedback.png') })
  await save.click()
  await expect(page.getByText('Across projects · feedback', { exact: true })).toBeVisible()
  await expect(page.getByText('Keep extra spacing around labels.', { exact: true })).toBeVisible()
})
