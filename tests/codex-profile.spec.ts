import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
test('settings shows the isolated checkout login command, then clears it after rechecking', async ({
  page,
}) => {
  await page.route('**/api/codex-profile', (r) =>
    r.fulfill({ json: { id: 'a'.repeat(24), phase: 'signed-out' } }),
  )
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

test('browser sign-in can be canceled, retried and confirmed without showing CLI output', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Settings', { exact: true }).click()
  const profile = page.getByLabel('Isolated Codex profile')
  const login = profile.getByRole('button', { name: 'Sign in with Codex' })
  let calls = 0
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/codex-login', async (r) => {
    const { id } = r.request().postDataJSON()
    calls++
    if (calls === 1) await held
    if (calls === 2) return r.fulfill({ status: 400, json: { error: 'private diagnostic' } })
    await r.fulfill({ json: { phase: 'signed-in', id } })
  })
  await login.click()
  await expect(profile).toContainText('Finish sign-in')
  await expect.poll(() => calls).toBe(1)
  await profile.getByRole('button', { name: 'Cancel' }).click()
  await expect(login).toBeVisible()
  release()
  await login.click()
  await expect(profile).toContainText('Sign-in not confirmed')
  await expect(profile).not.toContainText('private diagnostic')
  await login.click()
  await expect(profile).toContainText('Signed in')
  await expect(profile.locator('code')).toHaveCount(0)
})

test('Settings identifies shared history and targets only the Factory home', async ({ page }) => {
  let id = ''
  await page.route('**/api/codex-login', (r) => {
    id = r.request().postDataJSON().id
    expect(id).toMatch(/^app-[a-f0-9]{24}$/)
    return r.fulfill({ json: { id, phase: 'signed-in' } })
  })
  await page.goto('/')
  await page.getByTitle('Settings', { exact: true }).click()
  const section = page.getByLabel('Isolated Codex profile')
  await expect(section).toContainText('Factory profile')
  await expect(section).toContainText('Projects share Codex history')
  await expect(section.locator('code')).toHaveText(
    'CODEX_HOME="$HOME/.software-factory/codex/app" codex login',
  )
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/app-profile.png' })
  await section.getByRole('button', { name: 'Sign in with Codex' }).click()
  await expect(section).toContainText('Signed in')
  await expect(section.locator('code')).toHaveCount(0)
})
