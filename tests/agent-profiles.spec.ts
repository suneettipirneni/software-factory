import { specialistProfiles } from '../src/workspace/specialistProfiles'
import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test('fresh agents keep names, expertise and independent assignments after adding a colleague', async ({
  page,
}) => {
  await page.goto('/')
  const open = async () => {
    await page.getByRole('button', { name: 'Views', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Agents', exact: true }).click()
  }
  await open()
  const cards = page.locator('.library [data-slot="card"]')
  const names = cards.locator('[data-slot="card-title"] button')
  await expect(cards).toHaveCount(7)
  const original = await names.allTextContents()
  expect(new Set(original).size).toBe(7)
  for (const name of original) expect(name).toMatch(/^[A-Z][a-z]+$/)
  const search = page.getByRole('searchbox', { name: 'Search agents' })
  await search.fill('Concurrency')
  await expect(cards).toHaveCount(1)
  await expect(cards).toContainText('Reviewer')
  await page.setViewportSize({ width: 320, height: 700 })
  const manage = cards.getByRole('button', { name: /^Manage / })
  await manage.press('Enter')
  await page.getByRole('menuitem', { name: 'Add colleague with same role' }).press('Enter')
  const dialog = page.getByRole('dialog')
  const name = await dialog.getByLabel('Name', { exact: true }).inputValue()
  expect(original).not.toContain(name)
  await expect(dialog.getByLabel('Default role', { exact: true })).toContainText('Reviewer')
  const jobTitle = dialog.getByLabel('Job title', { exact: true })
  await expect(jobTitle).toHaveValue('Security reviewer')
  await jobTitle.fill('Compiler specialist')
  const areas = dialog.getByLabel('Expertise', { exact: true })
  await expect(areas).toHaveValue(/Concurrency/)
  const save = dialog.getByRole('button', { name: 'Save agent' })
  await areas.fill('a'.repeat(41))
  await expect(save).toBeDisabled()
  await expect(dialog.getByRole('alert')).toContainText('40 characters')
  await areas.fill('Rust, Compiler design, rust')
  await expect(save).toBeEnabled()
  expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await save.press('Enter')
  await expect(cards).toHaveCount(8)
  await search.fill('Compiler specialist')
  await expect(cards).toHaveCount(1)
  await expect(names).toHaveText(name)
  await expect(cards.getByRole('listitem')).toHaveText(['Rust', 'Compiler design'])
  expect(await cards.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await page.evaluate(() =>
    (window as unknown as { __factoryFlushWrites: () => Promise<void> }).__factoryFlushWrites(),
  )
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.reload()
  await open()
  await expect(names).toHaveText([name, ...original])
  await page.getByTitle('Configure ' + name, { exact: true }).click()
  await expect(areas).toHaveValue('Rust, Compiler design')
  await expect(jobTitle).toHaveValue('Compiler specialist')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test.describe('saved profiles', () => {
  test.use({ legacyAgents: true })
  test('add missing specialists once without renaming existing staff', async ({ page }) => {
    await page.goto('/')
    const open = async () => {
      await page.getByRole('button', { name: 'Views', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Agents', exact: true }).click()
    }
    await open()
    const cards = page.locator('.library [data-slot="card"]')
    await expect(cards).toHaveCount(4)
    const add = page.getByRole('button', { name: /Add missing specialists/ })
    const complete = specialistProfiles.length
    expect(complete).toBeGreaterThanOrEqual(20)
    await expect(add).toContainText('(' + (complete - 4) + ')')
    await add.press('Enter')
    await expect(cards).toHaveCount(complete)
    await expect(add).toHaveCount(0)
    await expect(page.getByTitle('Configure Builder', { exact: true })).toBeVisible()
    await page.evaluate(() =>
      (window as unknown as { __factoryFlushWrites: () => Promise<void> }).__factoryFlushWrites(),
    )
    await page.reload()
    await open()
    await expect(cards).toHaveCount(complete)
    await expect(add).toHaveCount(0)
    await page.getByRole('searchbox', { name: 'Search agents' }).fill('Delivery manager')
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText('Milestones')
  })
})

test('a manager hands a session to an engineer without transferring write consent', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const person = async (id: string) =>
    (await page.locator('[data-profile-id="' + id + '"]').getAttribute('title'))!.slice(8)
  const manager = await person('lead-delivery')
  const backend = await person('build-api')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Repair our backend SQL API')
  const agent = page.getByLabel('Codex agent', { exact: true })
  const access = page.getByLabel('Access', { exact: true })
  const pick = async (name: string) => {
    await agent.click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await pick(manager)
  await expect(access).toContainText('Read only')
  await access.click()
  await expect(page.getByRole('option', { name: 'Workspace write' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  const transfer = page.getByRole('button', { name: /^Switch to / })
  await expect(transfer).toContainText(backend)
  await transfer.click()
  await expect(agent).toContainText(backend)
  await expect(page.getByLabel('Session title')).toHaveValue('Repair our backend SQL API')
  await access.click()
  await page.getByRole('option', { name: 'Workspace write' }).click()
  await expect(access).toContainText('Workspace write')
  await pick(manager)
  await expect(access).toContainText('Read only')
})
