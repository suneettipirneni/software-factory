import { openView } from './fixtures/openView'
import { expect } from '@playwright/test'
import { test } from './fixtures/workspace'
import { join } from 'node:path'

test('an agent finding opens the right thread, local chat stays local and guidance reaches the running job once', async ({
  page,
}) => {
  const title = 'Test Team publisher ' + crypto.randomUUID().slice(0, 8)
  const finding = 'Refund exceeds the original payment.'
  const commands: string[] = []
  let launches = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) launches++
    if (r.url().endsWith('/api/steer')) commands.push(r.postDataJSON().text)
  })
  async function capture(name: string) {
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
  }
  // A fast tool can publish its finding before the renderer receives the
  // admission response. Simulate network latency after the server accepts.
  await page.route('**/api/start', async (route) => {
    const response = await route.fetch()
    await new Promise((resolve) => setTimeout(resolve, 600))
    await route.fulfill({ response })
  })
  await page.addInitScript(() => localStorage.setItem('factory.skipWelcome', '1'))
  await page.goto('/')
  await openView(page, 'Factory floor')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill(title)
  await page.getByText('Run with Codex', { exact: true }).click()
  const log = page.locator('.inspector .log')
  await expect(log).toContainText('Waiting for guidance.', { timeout: 15000 })
  const note = log.locator('[data-kind="finding"]')
  await expect(note).toContainText(finding)
  await page.locator('.floor.ready').waitFor({ timeout: 20000 })
  await capture('01-transcript')
  const thread = () => note.getByRole('button', { name: 'Open team thread' }).click()
  await thread()
  const post = page.locator('.team-message').filter({ hasText: finding })
  await expect(post).toHaveCount(1)
  async function checkResult() {
    const root = page.locator('.team-message').first()
    await expect(root).toContainText(title)
    await expect(root).not.toContainText('Finished after steering.')
    const result = post.getByRole('button', { name: 'Session result', exact: true })
    await result.click()
    await expect(post).toContainText('Finished after steering.')
  }
  const composer = page.getByLabel('Team message')
  const steer = page.getByRole('button', { name: 'Steer session', exact: true })
  await composer.fill('I am checking the release notes.')
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(composer).toHaveText('')
  expect(commands).toHaveLength(0)
  await composer.fill('Rejected')
  await steer.click()
  await expect(page.getByText(/Codex rejected/)).toBeVisible()
  await expect(composer).toHaveText('Rejected')
  const instruction = 'Verify the tax calculation before closing.'
  await composer.fill(instruction)
  await capture('02-active')
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  const blocked = page.waitForRequest('**/api/steer')
  await page.route(
    '**/api/steer',
    async (route) => {
      await hold
      await route.continue()
    },
    { times: 1 },
  )
  await steer.click()
  await blocked
  await composer.fill('Complete now')
  release()
  const sent = page.locator('.team-message').filter({ hasText: instruction })
  await expect(sent).toHaveCount(1)
  await expect(composer).toHaveText('Complete now')
  await page.setViewportSize({ width: 320, height: 800 })
  await capture('03-receipt-320')
  await steer.click()
  await expect(steer).toHaveCount(0)
  await expect(composer).toHaveText('')
  await checkResult()
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.reload()
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByText(title, { exact: true }).first().click()
  await expect(note).toHaveCount(1)
  await expect(log).toContainText(instruction)
  await expect(log).not.toContainText('I am checking the release notes.')
  await thread()
  await checkResult()
  await expect(post).toHaveCount(1)
  await expect(sent).toHaveCount(1)
  await expect(
    page.locator('.team-message').filter({ hasText: 'I am checking the release notes.' }),
  ).toHaveCount(1)
  await capture('04-replayed')
  await page.getByTitle('Sessions', { exact: true }).click()
  await page.getByText(title, { exact: true }).first().click()
  await page.getByLabel('Message', { exact: true }).fill('Report a supporting finding')
  await page.getByLabel('Send to Codex').click()
  await expect(log).toContainText('Clamp the final total at zero.')
  await page.reload()
  // The clean read-only follow-up is filed automatically. Reopen the same
  // session from History and verify both results remain attached to their notes.
  await openView(page, 'History')
  await page.getByRole('region', { name: 'Sessions' }).getByText(title, { exact: true }).click()
  await note.last().getByRole('button', { name: 'Open team thread' }).click()
  await checkResult()
  const next = page.locator('.team-message').filter({ hasText: 'The discount exceeds the price.' })
  await next.getByRole('button', { name: 'Session result', exact: true }).click()
  await expect(next).toContainText('Clamp the final total at zero.')
  await expect(next).not.toContainText('Finished after steering.')
  await expect(post).not.toContainText('Clamp the final total at zero.')
  await capture('05-two-results')
  expect(launches).toBe(2)
  expect(commands).toEqual(['Rejected', instruction, 'Complete now'])
})
