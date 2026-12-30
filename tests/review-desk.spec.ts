import { expect, test } from '@playwright/test'
import type { Task } from '../src/tasks/types'

test('reviewers can navigate sections, focus failures and curate individual results', async ({
  page,
  baseURL,
}) => {
  const task: Task = {
    title: 'Verify checkout rounding',
    id: 949,
    repo: 'factory/cart',
    branch: 'main',
    stage: 'Review',
    agent: 'Codex',
    source: 'Demo',
    seconds: 42,
    entries: [
      {
        kind: 'diff',
        text: 'src/cart.ts',
        detail: '@@ -1 +1 @@\n-return total\n+return round(total)\n',
      },
      {
        kind: 'tool',
        text: 'Run pnpm test cart',
        detail: 'Expected 1.25, received 1.24',
        toolState: 'output-error',
      },
      { kind: 'tool', text: 'Run pnpm lint', detail: 'No warnings' },
      {
        kind: 'assistant',
        text: 'Rounded the total after applying discounts. One boundary case still fails.',
      },
    ],
    comments: [
      {
        id: 'line',
        index: 0,
        path: 'src/cart.ts',
        line: { side: 'additions', start: 1, end: 1 },
        body: 'Should we round each line before summing?',
        resolved: false,
      },
    ],
    acceptance: [
      { text: 'Integer totals stay unchanged', done: true },
      { text: 'Half cents round up', done: false },
      { text: 'Refunds keep their sign', done: true },
      { text: 'Discounts apply before rounding', done: false },
    ],
    evidence: 'Manual check',
  }
  const seed = await page.request.post('/api/state', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: { key: 'tasks', value: [task] },
  })
  expect(seed.ok()).toBeTruthy()
  await page.goto('/')
  await page.getByTitle('Review inbox').click()
  await page.locator('.row').filter({ hasText: task.title }).click()
  const desk = page.locator('.delivery')
  const nav = desk.getByRole('navigation', { name: 'Review sections' })
  await expect(nav).toBeVisible()
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => document.fonts.ready)
    for (const selector of ['.desk-nav', '.delivery-scroll', '.decision']) {
      expect(
        await desk.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1)
    }
    if (process.env.FACTORY_EVIDENCE)
      await desk.screenshot({ path: process.env.FACTORY_EVIDENCE + '/desk-' + width + '.png' })
  }
  await expect(desk.locator('.result-line')).toHaveCount(0)
  await expect(desk.getByRole('button', { name: 'Command history' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  await nav.getByRole('button', { name: /Threads/ }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(nav.getByRole('button', { name: /Failed/ })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(desk.getByRole('region', { name: 'Verification results' })).toBeFocused()
  await desk.getByRole('button', { name: 'Failed only' }).click()
  await expect(desk.locator('.result-line')).toHaveCount(1)
  await desk.getByRole('button', { name: /Attach result:/ }).click()
  const proof = desk.getByLabel('Evidence', { exact: true })
  await expect(proof).toHaveValue(/^Manual check\n\n.*Failed\n.*test cart\nExpected/)
  await expect(proof).not.toHaveValue(/No warnings/)
  await expect(desk.getByRole('button', { name: /Attached:/ })).toBeDisabled()
  await expect(desk.getByRole('button', { name: 'Approve delivery' })).toBeDisabled()
  await nav.getByRole('button', { name: /Threads/ }).click()
  await desk.getByRole('button', { name: 'Resolve', exact: true }).click()
  await desk.getByRole('button', { name: 'Add feedback' }).click()
  await expect(desk.getByLabel('Review notes')).toBeFocused()
  await desk.getByRole('button', { name: 'Hide verified checks' }).click()
  await expect(desk.locator('.check-row')).toHaveCount(2)
  await desk.getByRole('button', { name: 'Show all checks' }).click()
  await expect(desk.locator('.check-row')).toHaveCount(4)
  await desk.getByRole('button', { name: '1 resolved' }).click()
  await desk.getByRole('button', { name: 'Reopen', exact: true }).click()
  await expect(desk.getByText('Should we round each line before summing?')).toBeVisible()
})
