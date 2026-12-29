import { expect, test } from '@playwright/test'
import type { Task } from '../src/tasks/types'

test('searches session work within a project, respects filters and opens the matched tab', async ({
  page,
  baseURL,
}) => {
  const task: Task = {
    id: 801,
    title: 'Investigate timeline',
    repo: 'acme/ui',
    source: 'Codex',
    agent: 'Codex',
    branch: 'main',
    stage: 'Review',
    seconds: 8,
    outcome: 'completed',
    entries: [
      { kind: 'user', text: 'Fix abandoned checkouts' },
      { kind: 'assistant', text: 'The timeout was off by one' },
      { kind: 'tool', text: 'pnpm verify:clock', detail: 'latency sample' },
      { kind: 'diff', text: 'src/timeline.ts', detail: '@@ -1 +1 @@\n-a\n+b\n' },
    ],
    comments: [
      {
        id: 'note',
        index: 3,
        path: 'src/timeline.ts',
        resolved: false,
        body: 'Use a monotonic timer',
        replies: [{ id: 'reply', body: 'Checked across reload', created: 1 }],
      },
    ],
  }
  const saved = await page.request.post('/api/state', {
    headers: { Origin: baseURL!, 'X-Factory': '1' },
    data: {
      key: 'tasks',
      value: [task, { ...task, id: 802, title: 'Unrelated', repo: 'acme/api' }],
    },
  })
  expect(saved.ok()).toBeTruthy()
  await page.goto('/')
  await page.getByTitle('Repository', { exact: true }).click()
  await page.getByRole('menuitem', { name: 'acme/ui' }).click()
  await page.getByTitle('Sessions', { exact: true }).click()
  const field = page.getByLabel('Search sessions', { exact: true })
  for (const [query, label, tab] of [
    ['abandoned', 'Prompt', 'Transcript'],
    ['OFF BY ONE', 'Reply', 'Transcript'],
    ['verify:clock', 'Command', 'Commands'],
    ['src/timeline.ts', 'Path', 'Changes'],
    ['across reload', 'Review', 'Review'],
  ]) {
    await field.fill(query)
    const match = page.locator('.session-name .work-match')
    await expect(match).toHaveCount(1)
    await expect(match).toContainText(label)
    await expect(page.locator('.sessions')).not.toContainText('Unrelated')
    await match.click()
    await expect(page.getByRole('tab', { name: new RegExp('^' + tab) })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await page.getByTitle('Close session', { exact: true }).click()
  }
  await page
    .getByRole('group', { name: 'Quick filters' })
    .getByRole('button', { name: /Active/ })
    .click()
  await expect(page.getByText('No matching sessions')).toBeVisible()
  await page
    .getByRole('group', { name: 'Quick filters' })
    .getByRole('button', { name: /All/ })
    .click()
  await page.getByLabel('Board view').click()
  await expect(page.locator('.board .work-match')).toContainText('Checked across reload')
})
