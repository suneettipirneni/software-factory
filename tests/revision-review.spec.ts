import { expect, test } from '@playwright/test'
import { join } from 'node:path'
import type { Task } from '../src/tasks/types'
test('review progress, outdated thread location and private reply drafts survive navigation and reload', async ({
  page,
  baseURL,
}) => {
  const file = 'src/ledger.ts'
  const patch = (n: number) =>
    '@@ -1,2 +1,2 @@\n-export const floor = ' +
    n +
    '\n+export const floor = ' +
    (n + 1) +
    '\n // totals\n'
  const task: Task = {
    title: 'Audit ledger changes',
    id: 1253,
    repo: 'factory/cart',
    agent: 'Codex',
    source: 'Demo',
    stage: 'Review',
    branch: 'main',
    seconds: 21,
    entries: [
      { kind: 'diff', text: 'src/first.ts', detail: patch(4) },
      { kind: 'diff', text: file, detail: patch(0) },
      { kind: 'diff', text: file, detail: patch(1) },
    ],
    comments: [
      {
        path: file,
        id: 'range',
        index: 0,
        line: { side: 'additions', start: 1, end: 1 },
        body: 'Is this safe for refunds?',
        resolved: false,
      },
    ],
    acceptance: [{ text: 'Refunds', done: true }],
    evidence: 'Checked',
  }
  const seed = await page.request.post('/api/state', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: { key: 'tasks', value: [task] },
  })
  expect(seed.ok()).toBeTruthy()
  const shot = async (name: string) => {
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
  }
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const inspector = page.locator('.inspector')
  async function open() {
    await page.goto('/')
    await page.getByTitle('Sessions', { exact: true }).click()
    await page.locator('.row').filter({ hasText: task.title }).click()
    await page.getByRole('tab', { name: /Changes/ }).click()
  }
  async function filter(text: string) {
    await btn('Filter patch revisions').click()
    await page.getByRole('menuitemradio', { name: new RegExp(text) }).click()
  }
  await open()
  await btn('Mark reviewed').click()
  await btn('Next unreviewed patch').click()
  await expect(page.locator('.change-reader section[data-target=true]')).toHaveAttribute(
    'aria-label',
    file + ' · Revision 1',
  )
  await expect(btn('Mark reviewed')).toHaveCount(2)
  await btn('Mark reviewed').first().click()
  await expect(inspector).toContainText('2/3 reviewed')
  await filter('Latest only')
  await expect(inspector).toContainText('2/2')
  await expect(inspector).not.toContainText('Is this safe for refunds?')
  await filter('Open threads')
  await expect(inspector).toContainText('1/2')
  await expect(inspector).toContainText('Outdated')
  await btn('Reply').click()
  const reply = page.getByLabel('Thread reply')
  const draft = 'Check zero-value refunds too'
  await reply.fill(draft)
  await expect(btn('Resolve')).toBeDisabled()
  await page.getByRole('tab', { name: 'Review', exact: true }).click()
  await expect(reply).toHaveValue(draft)
  await expect(btn('Approve delivery')).toBeDisabled()
  await shot('01-draft')
  await page.getByRole('tab', { name: 'Transcript' }).click()
  await btn('Use notes').click()
  await expect(page.getByLabel('Message', { exact: true })).not.toHaveValue(new RegExp(draft))
  await expect(btn('Use notes')).toBeDisabled()
  await page.reload()
  await open()
  await expect(inspector).toContainText('2/3 reviewed')
  await page.getByRole('tab', { name: 'Review', exact: true }).click()
  await expect(reply).toHaveValue(draft)
  await btn('View patch').click()
  await expect(page.locator('section[data-target=true]')).toHaveAttribute(
    'aria-label',
    file + ' · Revision 1',
  )
  await expect(reply).toHaveValue(draft)
  await shot('02-location')
  const marker = page.locator('[data-thread-marker="range"]')
  await expect(marker).toBeVisible()
  await expect(page.locator('[data-selected-line]').first()).toBeVisible()
  await marker.click()
  await expect(page.locator('[data-thread-id="range"]:focus-within')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 780 })
  await reply.scrollIntoViewIfNeeded()
  await shot('03-mobile')
  for (const sel of ['.revision-bar', '.change-toolbar', '.change-reader', '.patch-note']) {
    expect(
      await page
        .locator(sel)
        .first()
        .evaluate((el) => el.scrollWidth - el.clientWidth),
      sel,
    ).toBeLessThanOrEqual(1)
  }
  await btn('Post reply').click()
  await expect(page.locator('.thread-reply')).toContainText(draft)
  await btn('Resolve').click()
  await filter('Unreviewed')
  await expect(btn('Mark reviewed')).toHaveCount(1)
  await btn('Mark reviewed').click()
  await expect(inspector).toContainText('All patches reviewed')
  await page.getByRole('tab', { name: 'Review', exact: true }).click()
  await expect(btn('Approve delivery')).toBeEnabled()
})
