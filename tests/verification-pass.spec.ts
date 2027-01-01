import { test } from './fixtures/workspace'
import { expect, type Locator } from '@playwright/test'

async function expectReviewed(log: Locator) {
  await expect(
    log.getByText('Independent review · Read only · Cycle 1', { exact: true }),
  ).toBeVisible({ timeout: 15000 })
  await expect(log).toContainText('Verdict: PASS')
  await expect(log).toContainText('Negative refund expected zero, observed zero.')
  await expect(log.getByText('Independent review passed · Cycle 1', { exact: true })).toBeVisible()
  await expect(log.getByText('Completed', { exact: true })).toBeVisible()
  await expect(log).not.toContainText('Verification needed')
}

test('an unverified patch gets one visible verification pass and independent review in the same session', async ({
  page,
}) => {
  let launches = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/api/start')) launches++
  })
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Depth fixture review refund')
  await page.getByLabel('Access', { exact: true }).click()
  await page.getByRole('option', { name: 'Workspace write' }).click()
  await expect(
    page.getByText(/independent read-only reviews and make corrections with the same write access/),
  ).toBeVisible()
  await expect(
    page.getByText(/These turns use Codex quota\. You can stop at any time\./),
  ).toBeVisible()
  await page.getByText('Run with Codex', { exact: true }).click()
  const log = page.locator('.inspector .log')
  await expect(log).toContainText('Checked boundaries.', { timeout: 15000 })
  await expect(log.getByText(/Checking the latest changes/)).toHaveCount(1)
  await expectReviewed(log)
  await expect(log).not.toContainText('Behavioral verification incomplete')
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible()
  expect(launches).toBe(1)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/verification-pass.png' })
})

test('an unverified patch stays visible in review after the agent claims success', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Depth fixture unresolved')
  await page.getByLabel('Access', { exact: true }).click()
  await page.getByRole('option', { name: 'Workspace write' }).click()
  await page.getByText('Run with Codex', { exact: true }).click()
  const log = page.locator('.inspector .log')
  await expect(log).toContainText('Checked boundaries.', { timeout: 15000 })
  await expect(log).toContainText('Verification needed')
  await expect(log).not.toContainText('Independent review')
  await expect(log).not.toContainText('Ready for review')
  await page.getByRole('tab', { name: 'Review' }).click()
  await expect(page.locator('.delivery-scroll')).toContainText('No passing behavioral check')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/verification-gap.png' })
  await page.getByRole('button', { name: 'Record evidence' }).click()
  await expect(page.locator('#evidence')).toBeFocused()
})

test('a passing suite does not hide unfinished plan steps', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Depth fixture already checked open plan')
  await page.getByLabel('Access', { exact: true }).click()
  await page.getByRole('option', { name: 'Workspace write' }).click()
  await page.getByText('Run with Codex', { exact: true }).click()
  await expect(page.locator('.inspector .log')).toContainText('Verification needed', {
    timeout: 15000,
  })
  await page.getByRole('tab', { name: 'Review' }).click()
  const warning = page
    .locator('.delivery-scroll [role="status"]')
    .filter({ hasText: 'Verification needed' })
  await expect(warning).toContainText('Exercise refund path')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/verification-plan.png' })
})

test('a question preserves failed verification until a matching rerun', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Carry fixture fail single turn')
  await page.getByLabel('Access', { exact: true }).click()
  await page.getByRole('option', { name: 'Workspace write' }).click()
  await page.getByText('Run with Codex', { exact: true }).click()
  const log = page.locator('.inspector .log')
  await expect(log).toContainText('Verification needed', { timeout: 15000 })
  await expect(log).not.toContainText('Independent review')
  const ask = async (text: string) => {
    await page.getByLabel('Message', { exact: true }).fill(text)
    await page.getByLabel('Send to Codex').click()
  }
  await ask('Carry fixture explain')
  await expect(log).toContainText('The refund case failed.')
  await expect(log).toContainText('Verification needed')
  await expect(log).not.toContainText('Independent review')
  const review = page.getByRole('tab', { name: 'Review' })
  await review.click()
  await expect(page.locator('.delivery-scroll')).toContainText(
    'A failing check still needs a successful rerun.',
  )
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/verification-resume.png' })
  await page.getByRole('tab', { name: 'Transcript' }).click()
  await ask('Carry fixture fixed')
  await expect(log).toContainText('The refund case passed.')
  await expectReviewed(log)
  await review.click()
  await expect(page.getByRole('button', { name: 'Reopen for review' })).toBeVisible()
  await expect(page.locator('.delivery-scroll')).not.toContainText('Verification needed')
})
test('combined shell writes show separate command inputs without inventing a patch', async ({
  page,
}) => {
  const command = `/bin/zsh -lc "cat > queue.dedup.test.mjs <<'EOF'
import test from 'node:test'
EOF
cat > queue.races.test.mjs <<'EOF'
import assert from 'node:assert/strict'
EOF"`
  const item = { type: 'command_execution', id: 'writes', command }
  const fixture = [
    { type: 'thread.started', ephemeral: true },
    { type: 'turn.started' },
    { type: 'item.started', item },
    { type: 'item.completed', item: { ...item, status: 'completed', exit_code: 0 } },
    {
      type: 'plan',
      steps: ['Write tests', 'Check retries'].map((step) => ({ step, status: 'completed' })),
    },
    {
      type: 'item.completed',
      item: {
        type: 'command_execution',
        id: 'suite',
        command: 'node --test',
        status: 'completed',
        exit_code: 0,
        aggregated_output: 'ℹ pass 7\nℹ fail 0',
      },
    },
    { type: 'turn.completed' },
  ]
    .map((event, seq) => JSON.stringify({ ...event, seq }))
    .join('\n')
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/events', (r) =>
    promise.then(() =>
      r.fulfill({
        contentType: 'application/x-ndjson',
        body:
          fixture +
          '\n' +
          JSON.stringify({ type: 'end', outcome: 'completed', resumable: false }) +
          '\n',
      }),
    ),
  )
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Protect queue retries')
  await page.getByLabel('Access', { exact: true }).click()
  await page.getByRole('option', { name: 'Workspace write' }).click()
  await page.getByText('Run with Codex', { exact: true }).click()
  const log = page.locator('.inspector .log')
  await expect(log).toContainText('Starting session')
  release()
  const summary = log.getByRole('button', { name: /Ready for review|Verification needed/ })
  await expect(summary).toContainText('2 files · 2/2 steps')
  await summary.click()
  await expect(log).toContainText('Check retries')
  await expect(log).toContainText('Last test run · 7 passed')
  await page.getByRole('tab', { name: /Changes.*2/ }).click()
  const writes = page.getByRole('region', { name: 'Shell writes' })
  await expect(writes.getByRole('button')).toHaveCount(2)
  await writes.getByRole('button', { name: /queue.races/ }).click()
  await expect(writes.locator('pre')).toContainText('node:assert')
  await expect(writes.locator('pre')).toBeInViewport()
  await expect
    .poll(() =>
      writes.locator('pre').evaluate((node) => {
        const panel = node.closest('[data-slot="accordion-content"]')
        return !!panel && panel.clientHeight >= node.clientHeight
      }),
    )
    .toBe(true)
  await expect(writes.locator('pre')).not.toContainText('node:test')
  await expect(page.getByText('No changes recorded')).toHaveCount(0)
})

test('a completed read-only answer stays conversational without granting approval', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('New session', { exact: true }).click()
  await page.getByLabel('Session title').fill('Carry fixture answer')
  await page.getByText('Run with Codex', { exact: true }).click()
  const panel = page.locator('.inspector')
  await expect(panel).toContainText('I checked the result.')
  await expect(panel.locator('.log').getByText('Completed', { exact: true })).toBeVisible()
  await expect(panel).not.toContainText('Approved')
  await expect(panel).not.toContainText('Independent review')
  await page.getByLabel('Message', { exact: true }).fill('Carry fixture fixed')
  await page.getByLabel('Send to Codex').click()
  await expect(panel).toContainText('The refund case passed.')
  await expect(panel.locator('.log').getByText('Completed', { exact: true })).toBeVisible()
  await expect(panel).not.toContainText('Independent review')
  await expect(panel).not.toContainText('Approved')
  await page.getByRole('tab', { name: 'Review' }).click()
  await page.getByText('Reopen for review').click()
  await expect(panel).toContainText('In review')
})
