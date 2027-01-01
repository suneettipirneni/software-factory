import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'

test('browser settings never offer native computer access', async ({ page }) => {
  await page.goto('/')
  await page.getByTitle('Settings', { exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Factory' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Computer use' })).toHaveCount(0)
})

test('desktop permissions come only from this checkout, including cancelled and rejected requests', async ({
  page,
}, info) => {
  const checkout = 'a'.repeat(24)
  let scope: string | undefined
  await page.route('**/api/info', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), checkoutId: scope } })
  })
  await page.addInitScript((checkout) => {
    const app = { id: 'app-1', name: 'Preview' }
    let grants: (typeof app)[] = []
    window.addEventListener('clear-grants', () => {
      grants = []
    })
    let picks = 0
    let failed = false
    window.factoryComputer = {
      status: async (key) => {
        if (key !== checkout) throw Error('Wrong checkout')
        return { apps: grants }
      },
      choose: async (key) => {
        if (key !== checkout) throw Error('Wrong checkout')
        if (++picks === 1)
          await new Promise((resolve) =>
            window.addEventListener('cancel-picker', resolve, { once: true }),
          )
        else grants = [app]
        return { apps: grants }
      },
      revoke: async (key, id) => {
        if (key !== checkout || id !== app.id) throw Error('Wrong app')
        if (!failed) {
          failed = true
          throw Error('Revoke failed.')
        }
        grants = []
        return { apps: grants }
      },
    }
  }, checkout)
  await page.goto('/')
  const settings = page.getByTitle('Settings', { exact: true })
  const tab = page.getByRole('tab', { name: 'Computer use' })
  await settings.click()
  const refresh = page.getByRole('button', { name: 'Recheck Codex', exact: true })
  await expect(refresh).toBeVisible()
  await expect(tab).toHaveCount(0)
  scope = checkout
  await refresh.click()
  await tab.focus()
  await page.keyboard.press('Enter')
  const panel = page.getByRole('tabpanel', { name: 'Computer use' })
  await expect(panel).toContainText('No launch permissions')
  await expect(panel).toContainText('no screen access')
  const guide = panel.getByText('macOS permissions guide')
  await guide.focus()
  await page.keyboard.press('Enter')
  await expect(panel.getByText(/No extra macOS permissions/)).toBeVisible()
  await expect(panel.getByRole('link')).toHaveCount(3)
  for (const link of await panel.getByRole('link').all()) {
    await expect(link).toHaveAttribute(
      'href',
      /^https:\/\/support\.apple\.com\/guide\/mac-help\/(mchl07817563|mh43185|mchld6aa7d23)\/mac$/,
    )
    await expect(link).toHaveAttribute('target', '_blank')
  }
  await panel.getByText(/If opening fails/).scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('permissions-guide.png') })
  await guide.click()
  const allow = panel.getByRole('button', { name: 'Allow app' })
  await allow.click()
  await expect(panel.getByRole('button', { name: 'Choosing' })).toBeDisabled()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(panel.getByRole('button', { name: 'Choosing' })).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new Event('cancel-picker')))
  await expect(panel).toContainText('No launch permissions')
  await allow.click()
  const revoke = panel.getByRole('button', { name: 'Revoke access to Preview' })
  await expect(revoke).toBeEnabled()
  await page.screenshot({ path: info.outputPath('computer.png') })
  await revoke.click()
  await expect(panel.getByRole('alert')).toContainText('Revoke failed')
  await expect(revoke).toBeDisabled()
  await expect(allow).toBeDisabled()
  await panel.getByRole('button', { name: 'Refresh' }).click()
  await expect(revoke).toBeEnabled()
  await page.setViewportSize({ width: 360, height: 810 })
  await page.getByRole('tab', { name: 'Factory' }).click()
  await tab.click()
  await expect(revoke).toBeInViewport()
  await expect(panel.getByText(/no screen access/)).toBeInViewport({ ratio: 0.99 })
  expect(
    await page.locator('.settings-body').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await page.screenshot({ path: info.outputPath('computer-small.png') })
  await revoke.click()
  await expect(panel).toContainText('No launch permissions')
  await expect(revoke).toHaveCount(0)
  await allow.click()
  await expect(revoke).toBeEnabled()
  await page.evaluate(() => {
    window.dispatchEvent(new Event('clear-grants'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(panel).toContainText('No launch permissions')
  await expect(revoke).toHaveCount(0)
})

test('a late response from the previous checkout cannot replace the current list', async ({
  page,
}) => {
  let scope = 'a'.repeat(24)
  await page.route('**/api/info', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), checkoutId: scope } })
  })
  await page.addInitScript(() => {
    window.factoryComputer = {
      status: async (key) => {
        if (key.startsWith('a')) {
          await new Promise((resolve) =>
            window.addEventListener('resolve-old', resolve, { once: true }),
          )
          return { apps: [{ id: 'old', name: 'Old app' }] }
        }
        return { apps: [{ id: 'new', name: 'New app' }] }
      },
      choose: async () => ({ apps: [] }),
      revoke: async () => ({ apps: [] }),
    }
  })
  await page.goto('/')
  await page.getByTitle('Settings', { exact: true }).click()
  await page.getByRole('tab', { name: 'Computer use' }).click()
  const panel = page.getByRole('tabpanel', { name: 'Computer use' })
  await expect(panel).toContainText('Checking app access')
  scope = 'b'.repeat(24)
  await page.getByRole('button', { name: 'Recheck Codex', exact: true }).click()
  await expect(panel).toContainText('New app')
  await page.evaluate(() => window.dispatchEvent(new Event('resolve-old')))
  await expect(panel).not.toContainText('Old app')
  await expect(panel).toContainText('New app')
})

test('control requires macOS access and explicit confirmation, then follows native stop', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    let permitted = false,
      confirmed = false,
      expiresAt: number | null = null
    window.addEventListener('permissions', () => {
      permitted = true
    })
    window.addEventListener('menu-stop', () => {
      expiresAt = null
    })
    window.factoryComputer = {
      status: async () => ({ apps: [] }),
      choose: async () => ({ apps: [] }),
      revoke: async () => ({ apps: [] }),
      control: async (_, action) => {
        if (action === 'start') {
          if (!permitted) throw Error('Not allowed')
          if (confirmed) expiresAt = Date.now() + 600000
          confirmed = true
        }
        if (action === 'stop') expiresAt = null
        return { screen: permitted, accessibility: permitted, expiresAt }
      },
    }
  })
  await page.goto('/')
  await page.getByTitle('Settings', { exact: true }).click()
  await page.getByRole('tab', { name: 'Computer use' }).click()
  const panel = page.getByRole('region', { name: 'Full computer access' })
  const start = panel.getByRole('button', { name: 'Allow for 10 minutes' })
  await expect(start).toBeDisabled()
  await start.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('missing.png') })
  await page.evaluate(() => window.dispatchEvent(new Event('permissions')))
  await panel.getByText('Recheck permissions').click()
  await start.click()
  await expect(panel.getByRole('status')).toHaveText('Off')
  await start.click()
  const stop = panel.getByRole('button', { name: 'Stop control' })
  await expect(stop).toBeEnabled()
  await page.screenshot({ path: info.outputPath('enabled.png') })
  await page.evaluate(() => window.dispatchEvent(new Event('menu-stop')))
  await expect(start).toBeEnabled()
  await start.click()
  await stop.click()
  await expect(start).toBeEnabled()
  await page.setViewportSize({ width: 360, height: 810 })
  await start.scrollIntoViewIfNeeded()
  expect(
    await page.locator('.settings-body').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await page.screenshot({ path: info.outputPath('small.png') })
})

test('stop supersedes a stale status poll and remains available if verification fails', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let mode = 'ready',
      stops = 0
    window.addEventListener('hold', () => {
      mode = 'hold'
    })
    window.addEventListener('fail', () => {
      mode = 'fail'
    })
    window.factoryComputer = {
      status: async () => ({ apps: [] }),
      choose: async () => ({ apps: [] }),
      revoke: async () => ({ apps: [] }),
      control: async (_, action) => {
        const status = { screen: true, accessibility: true }
        if (action === 'stop') {
          document.body.dataset.stops = String(++stops)
          mode = 'ready'
          return { ...status, expiresAt: null }
        }
        if (mode === 'hold') {
          document.body.dataset.held = 'true'
          await new Promise((done) => window.addEventListener('release', done, { once: true }))
        }
        if (mode === 'fail') throw Error('Cannot verify control')
        return { ...status, expiresAt: Date.now() + 600000 }
      },
    }
  })
  await page.goto('/')
  await page.getByTitle('Settings', { exact: true }).click()
  await page.getByRole('tab', { name: 'Computer use' }).click()
  const panel = page.getByRole('region', { name: 'Full computer access' })
  const stop = panel.getByRole('button', { name: 'Stop control' })
  const status = panel.getByRole('status')
  await expect(status).toContainText('On until')
  await page.evaluate(() => {
    window.dispatchEvent(new Event('hold'))
    window.dispatchEvent(new Event('focus'))
  })
  await expect(page.locator('body')).toHaveAttribute('data-held', 'true')
  await stop.click()
  await expect(status).toHaveText('Off')
  await page.evaluate(() => window.dispatchEvent(new Event('release')))
  await expect(status).toHaveText('Off')
  await page.evaluate(() => {
    window.dispatchEvent(new Event('hold'))
    window.dispatchEvent(new Event('focus'))
  })
  await expect(status).toHaveText('Checking…')
  await expect(panel.getByRole('button', { name: 'Allow for 10 minutes' })).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new Event('release')))
  await expect(status).toContainText('On until')
  await page.evaluate(() => {
    window.dispatchEvent(new Event('fail'))
    window.dispatchEvent(new Event('focus'))
  })
  await expect(status).toHaveText('Unknown')
  await stop.click()
  await expect(status).toHaveText('Off')
  await expect(page.locator('body')).toHaveAttribute('data-stops', '2')
})
