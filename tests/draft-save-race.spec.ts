import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test('a superseded receipt leaves the unsaved brief open without a success toast', async ({
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await page.getByTitle('Goals', { exact: true }).click()
  await button('New goal').click()
  const title = page.getByLabel('Goal title', { exact: true })
  await title.fill('Inventory')
  await page.getByLabel('Desired result').fill('Check the checkout')
  await page.route('**/api/goal-drafts', async (route) => {
    const request = route.request().postDataJSON()
    if (request.action !== 'save') return route.continue()
    const receipt = await route.fetch()
    let [saved] = await receipt.json()
    // Commit two later edits through the real endpoint before delivering the receipt.
    for (const title of ['Counts', 'Final']) {
      const edit = await route.fetch({
        postData: JSON.stringify({
          ...request,
          revision: saved.revision,
          input: { ...request.input, title },
        }),
      })
      expect(edit.ok()).toBe(true)
      saved = (await edit.json())[0]
      expect(saved.input.title).toBe(title)
    }
    await route.fulfill({ response: receipt })
  })
  await button('Save draft').click()
  await expect(page.getByRole('dialog')).toContainText('Draft changed in another window')
  await expect(title).toHaveValue('Inventory')
  await expect(page.getByLabel('Desired result')).toHaveValue('Check the checkout')
  await expect(page.getByText('Draft saved in Goals')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await button('Goal drafts').click()
  await expect(button('Edit Final')).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText('1 of 30')
})
