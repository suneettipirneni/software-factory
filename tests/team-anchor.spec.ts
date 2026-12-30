import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { test } from './fixtures/workspace'

test('a live update appears once, stays in its thread and survives reload', async ({ page }) => {
  const repo = 'local/cart'
  const job = randomUUID()
  const created = Date.now() - 15000
  const body = 'I reproduced the timeout on the last batch.'
  const title = 'Investigate checkout timeouts'
  const teamUpdate = {
    kind: 'finding',
    author: 'Lee',
    repo,
    id: randomUUID(),
    source: 103,
    job,
    body,
    created: created + 1,
  }
  const result = 'All twelve batches completed after the retry.'
  let following = true
  let answer = body
  await page.route('**/api/info', async (r) => {
    const response = await r.fetch()
    await r.fulfill({ response, json: { ...(await response.json()), project: repo } })
  })
  await page.route('**/api/state', (r) =>
    r.fulfill({
      json: r.request().postDataJSON().key
        ? { revision: '1' }
        : {
            tasks: [
              {
                repo,
                job,
                createdAt: created,
                id: 103,
                author: 'Lee',
                profile: 'Lee',
                agent: 'Codex',
                source: 'Codex',
                branch: 'main',
                title,
                outcome: following ? 'running' : 'completed',
                stage: following ? 'Building' : 'Review',
                seconds: 0,
                following,
                entries: [
                  { kind: 'status', text: body, teamUpdate },
                  { kind: 'assistant', text: answer, streaming: following },
                ],
              },
            ],
          },
    }),
  )
  await page.route('**/api/events', () => {})
  await page.goto('/')
  const toggle = page.getByRole('button', { name: 'Session result', exact: true })
  for (const phase of ['streaming', 'duplicate', 'distinct']) {
    const live = phase === 'streaming'
    if (phase === 'distinct') answer = result
    if (!live) {
      following = false
      await page.reload()
    }
    await page.getByTitle('Team', { exact: true }).click()
    await page
      .locator('.team-channels')
      .getByRole('button', { name: /^engineering/i })
      .click()
    const root = page.locator('[data-message-id="session-103"]')
    await expect(root).toContainText(title)
    await expect(root).not.toContainText(body)
    await expect(page.getByText(body, { exact: true })).toHaveCount(1)
    if (phase === 'distinct') {
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await toggle.click()
      await expect(page.getByText(result, { exact: true })).toHaveCount(1)
      await expect(root).not.toContainText(result)
      await toggle.click()
      const search = page.getByRole('searchbox', { name: 'Search messages' })
      await search.fill('twelve batches')
      await expect(page.getByText(result, { exact: true })).toBeVisible()
      await search.clear()
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    } else await expect(toggle).toHaveCount(0)
    if (live) {
      const strip = page.getByRole('region', { name: 'Active project sessions' })
      await expect(strip).not.toContainText(body)
      await expect(strip).toContainText('#engineering')
      await expect(page.getByRole('status', { name: 'Lee is typing' })).toHaveCount(1)
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'session-anchor.png') })
      await strip.getByRole('button', { name: /Lee/ }).click()
      await expect(page.locator('.team-message[data-jump]')).toContainText(body)
      await expect(page.getByText(body, { exact: true })).toHaveCount(1)
    }
  }
})

test('a long standalone answer expands in place and can be found past its preview', async ({
  page,
}) => {
  const job = randomUUID()
  const repo = 'local/cart'
  const answer =
    'The migration is safe. ' +
    'This step was verified. '.repeat(45) +
    '\n\n**Rollback instructions**'
  await page.route('**/api/info', async (r) => {
    const response = await r.fetch()
    await r.fulfill({ response, json: { ...(await response.json()), project: repo } })
  })
  await page.route('**/api/state', (r) =>
    r.fulfill({
      json: r.request().postDataJSON().key
        ? { revision: '1' }
        : {
            tasks: [
              {
                id: 104,
                job,
                repo,
                createdAt: Date.now() - 20000,
                source: 'Codex',
                agent: 'Codex',
                profile: 'Lee',
                branch: 'main',
                title: 'Audit migration',
                stage: 'Review',
                outcome: 'completed',
                seconds: 10,
                following: false,
                base: 1,
                entries: [
                  { kind: 'user', text: 'Private instructions' },
                  { kind: 'assistant', text: answer },
                ],
              },
            ],
          },
    }),
  )
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page
    .locator('.team-channels')
    .getByRole('button', { name: /^engineering/i })
    .click()
  const result = page.locator('[data-message-id="session-result-' + job + '"]')
  const button = result.getByRole('button', { name: 'Full result' })
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await expect(result).not.toContainText('Rollback instructions')
  await button.press('Enter')
  await expect(result.getByText('Rollback instructions', { exact: true })).toBeVisible()
  await expect(result.getByText(/^The migration is safe/).filter({ visible: true })).toHaveCount(1)
  await button.press('Space')
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  const search = page.getByRole('searchbox', { name: 'Search messages' })
  await search.fill('Rollback instructions')
  await expect(result.getByText('Rollback instructions', { exact: true })).toBeVisible()
  await search.clear()
  await expect(button).toHaveAttribute('aria-expanded', 'false')
})

test('a Team finding opens its exact older turn and can return to the live tail', async ({
  page,
}) => {
  const repo = 'local/cart'
  const job = randomUUID()
  const created = Date.now() - 60000
  const body = 'Found the failed retry.'
  const note = {
    author: 'Lee',
    repo,
    job,
    source: 103,
    created: created + 1,
    kind: 'finding',
    body,
    id: randomUUID(),
  }
  const entries = Array.from({ length: 225 }, (_, i) =>
    i === 20
      ? { kind: 'status', text: body, teamUpdate: note }
      : {
          kind: 'assistant',
          text: i === 224 ? 'Current answer' : i % 10 === 0 ? body : 'Checkpoint ' + i,
        },
  )
  await page.route('**/api/info', async (r) => {
    const response = await r.fetch()
    await r.fulfill({ response, json: { ...(await response.json()), project: repo } })
  })
  await page.route('**/api/state', (r) =>
    r.fulfill({
      json: r.request().postDataJSON().key
        ? { revision: '1' }
        : {
            tasks: [
              {
                id: 103,
                job,
                repo,
                createdAt: created,
                source: 'Codex',
                agent: 'Codex',
                profile: 'Lee',
                branch: 'main',
                title: 'Check retries',
                stage: 'Review',
                outcome: 'completed',
                seconds: 30,
                following: false,
                entries,
              },
            ],
          },
    }),
  )
  await page.setViewportSize({ width: 1580, height: 900 })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page
    .locator('.team-channels')
    .getByRole('button', { name: /^engineering/i })
    .click()
  const post = page.locator('[data-message-id="team-update-' + note.id + '"]')
  await post.getByRole('button', { name: /^Transcript SF-/ }).click()
  const log = page.locator('.inspector .log')
  const target = log.locator('.turn:focus [data-kind="finding"]')
  await expect(target).toContainText(body)
  await expect(target).toBeInViewport()
  await expect(log.locator('.turn')).toHaveCount(80)
  await expect(log).not.toContainText('Current answer')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'finding-jump.png') })
  await log.getByRole('button', { name: 'Latest' }).click()
  await expect(log.getByText('Current answer', { exact: true })).toBeInViewport()
})
