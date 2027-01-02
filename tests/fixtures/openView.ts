import type { Page } from '@playwright/test'

// Use the same navigation as a person, including the expanded sidebar.
export async function openView(page: Page, name: string) {
  const rail = page.getByRole('navigation', { name: 'Workspace', exact: true })
  const toggle = rail.getByTitle('Toggle navigation labels')
  await toggle.waitFor({ state: 'attached' })
  const button = rail.getByTitle(name, { exact: true })
  if (await button.count()) return button.click()
  await rail.getByRole('button', { name: 'Views', exact: true }).click()
  await page
    .getByRole('menuitem')
    .and(page.getByTitle(name, { exact: true }))
    .click()
}
