import { test, expect } from '@playwright/test'
import { factorySource } from '../shared/appUpdate'

const sha = 'c'.repeat(40)
const url = 'https://api.github.com/repos/suneettipirneni/software-factory/commits/main'

test('browser checks on demand, refuses malformed revisions and offers a pinned fast-forward', async ({
  page,
}) => {
  let checks = 0
  await page.route(url, (route) =>
    route.fulfill({
      json: {
        sha: ++checks === 1 ? 'not-a-sha' : sha,
        commit: { message: 'Improve Team\n\nDetails' },
      },
    }),
  )
  await page.goto('/')
  await page.getByTitle('Settings', { exact: true }).click()
  await page.getByText('Runner & diagnostics', { exact: true }).click()
  const panel = page.getByLabel('Factory updates')
  expect(checks).toBe(0)
  await panel.getByText('Check for updates').click()
  await expect(panel.getByRole('alert')).toBeVisible()
  await expect(panel.getByRole('link')).toHaveCount(0)
  await panel.getByText('Check for updates').click()
  await expect(panel.getByRole('link')).toHaveAttribute('href', factorySource + '/commit/' + sha)
  await expect(panel).not.toContainText('Details')
  const copy = panel.getByText('Copy update command')
  await expect(copy).toHaveAttribute('title', new RegExp(sha + ' && git merge --ff-only'))
  await expect(panel.getByText('Build update')).toHaveCount(0)
})

test('a desktop build stays visible after closing Settings and install refuses a busy workspace', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let status: import('../shared/appUpdate').UpdateStatus = { phase: 'idle' }
    window.factoryUpdate = {
      status: async () => status,
      build: async (sha) => {
        status = { phase: 'building', sha, step: 'Install Electron' }
        window.addEventListener('finish-build', () => (status = { phase: 'ready', sha }), {
          once: true,
        })
        return status
      },
      install: async (sha) =>
        (status = { phase: 'ready', sha, error: 'Finish running sessions before restarting.' }),
    }
  })
  await page.route(url, (route) =>
    route.fulfill({ json: { sha, commit: { message: 'Improve Team' } } }),
  )
  await page.goto('/')
  const settings = page.getByTitle('Settings', { exact: true })
  await settings.click()
  await page.getByText('Runner & diagnostics', { exact: true }).click()
  const panel = page.getByLabel('Factory updates')
  await panel.getByText('Check for updates').click()
  await panel.getByText('Build update').click()
  await expect(panel.getByRole('progressbar')).toBeVisible()
  await page.keyboard.press('Escape')
  await settings.click()
  await page.getByText('Runner & diagnostics', { exact: true }).click()
  await expect(panel).toContainText('Install Electron')
  await page.evaluate(() => window.dispatchEvent(new Event('finish-build')))
  await panel.getByText('Install and restart').click()
  await expect(panel.getByRole('alert')).toContainText('Finish running')
})
