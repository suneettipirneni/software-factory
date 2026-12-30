import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
test('settings shows the isolated checkout login command, then clears it after rechecking', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Settings', { exact: true }).click()
  const profile = page.getByLabel('Isolated Codex profile')
  await expect(profile).toContainText('Sign in required')
  await expect(profile.locator('code')).toHaveText(
    /^CODEX_HOME="\$HOME\/\.software-factory\/codex\/[a-f0-9]{24}" codex login$/,
  )
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/isolated-profile.png' })
  await page.route('**/api/codex-profile', (r) =>
    r.fulfill({ json: { id: 'a'.repeat(24), phase: 'signed-in' } }),
  )
  await profile.getByRole('button', { name: 'Recheck sign-in' }).click()
  await expect(profile).toContainText('Signed in')
  await expect(profile.locator('code')).toHaveCount(0)
})
