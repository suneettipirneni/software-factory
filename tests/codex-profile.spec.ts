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
  await page.getByText('Runner & diagnostics', { exact: true }).click()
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
  await page.getByText('Runner & diagnostics', { exact: true }).click()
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
  await page.getByText('Runner & diagnostics', { exact: true }).click()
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

test('closing Settings keeps the same callback alive until sign-in finishes', async ({ page }) => {
  const id = 'app-' + 'a'.repeat(24)
  let signed = false
  let attempts = 0
  let finish!: () => void
  const hold = new Promise<void>((r) => {
    finish = r
  })
  await page.route('**/api/codex-profile', (r) =>
    r.fulfill({ json: { id, phase: signed ? 'signed-in' : 'signed-out' } }),
  )
  await page.route('**/api/codex-login', async (r) => {
    attempts++
    await hold
    signed = true
    await r.fulfill({ json: { id, phase: 'signed-in' } })
  })
  const settings = page.getByTitle('Settings', { exact: true })
  await page.goto('/')
  await settings.click()
  await page.getByText('Runner & diagnostics', { exact: true }).click()
  const profile = page.getByLabel('Isolated Codex profile')
  try {
    await profile.getByRole('button', { name: 'Sign in with Codex' }).click()
    await expect.poll(() => attempts).toBe(1)
    await page.keyboard.press('Escape')
    await expect(profile).toHaveCount(0)
    await settings.click()
    await page.getByText('Runner & diagnostics', { exact: true }).click()
    await expect(profile).toContainText('Finish sign-in')
    expect(attempts).toBe(1)
    await page.keyboard.press('Escape')
    await expect(profile).toHaveCount(0)
    finish()
    await expect(page.getByText('Signed in to Codex', { exact: true })).toBeVisible()
    await settings.click()
    await page.getByText('Runner & diagnostics', { exact: true }).click()
    await expect(profile).toContainText('Signed in')
    expect(attempts).toBe(1)
  } finally {
    finish()
  }
})

test('a failed localhost callback can switch to the bundled CLI device flow', async ({ page }) => {
  const id = 'app-' + 'd'.repeat(24)
  const launcher =
    '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
  await page.route('**/api/codex-profile', (r) =>
    r.fulfill({ json: { id, phase: 'signed-out', launcher } }),
  )
  await page.route('**/api/codex-login', (r) =>
    r.fulfill({ status: 400, json: { error: 'private' } }),
  )
  await page.goto('/')
  await page.getByTitle('Settings', { exact: true }).click()
  await page.getByText('Runner & diagnostics', { exact: true }).click()
  const profile = page.getByLabel('Isolated Codex profile')
  await profile.getByRole('button', { name: 'Sign in with Codex' }).click()
  await expect(profile).toContainText('Sign-in not confirmed')
  await profile.getByRole('button', { name: /Use a device code/ }).click()
  await expect(profile.locator('code')).toHaveText(
    'CODEX_HOME="$HOME/.software-factory/codex/app" ' + launcher + ' login --device-auth',
  )
  await expect(profile.getByRole('button', { name: 'Sign in with Codex' })).toHaveCount(0)
  await expect(profile.getByRole('button', { name: 'Copy device login command' })).toBeVisible()
  for (const width of [1200, 360]) {
    await page.setViewportSize({ width, height: 780 })
    await expect(profile.locator('code')).toBeVisible()
    expect(await profile.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/device-' + width + '.png' })
  }
  await profile.getByRole('button', { name: 'Use browser login instead' }).click()
  await expect(profile.getByRole('button', { name: 'Sign in with Codex' })).toBeVisible()
  await expect(profile.getByText('Recheck sign-in', { exact: true })).toBeVisible()
})
