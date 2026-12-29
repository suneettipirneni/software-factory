import { expect, test, type Page } from '@playwright/test'
import type { Task } from '../src/tasks/types'

function delivery(id: number, title: string): Task {
  return {
    id,
    title,
    repo: 'factory/cart',
    branch: 'main',
    stage: 'Review',
    source: 'Demo',
    agent: 'Codex',
    seconds: 12,
    outcome: 'completed',
    acceptance: [{ text: 'Totals agree', done: true }],
    evidence: 'Verified manually.',
    entries: [{ kind: 'assistant', text: 'Confirmed the total.' }],
  }
}

async function inbox(page: Page, origin: string, tasks: Task[]) {
  const response = await page.request.post('/api/state', {
    headers: { Origin: origin, 'X-Factory': '1' },
    data: { key: 'tasks', value: tasks },
  })
  expect(response.ok()).toBeTruthy()
  await page.goto('/')
  await page.getByTitle('Review inbox').click()
}

test('approval advances in visible order, skips snoozed items and wraps inside the search', async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await inbox(page, baseURL!, [
    delivery(901, 'Excluded'),
    delivery(902, 'Totals A'),
    delivery(903, 'Totals B'),
    { ...delivery(904, 'Totals C'), snooze: Date.now() + 60000 },
    delivery(905, 'Totals D'),
  ])
  await page.getByLabel('Search sessions', { exact: true }).fill('Totals')
  await expect(page.locator('.next-decision')).toContainText('Totals A')
  await page.locator('.row').filter({ hasText: 'Totals B' }).click()
  for (const [id, title] of [
    [905, 'Totals D'],
    [902, 'Totals A'],
  ] as const) {
    await page.getByRole('checkbox', { name: new RegExp('After approval, open SF-' + id) }).click()
    await page.getByRole('button', { name: 'Approve delivery' }).click()
    await expect(page.locator('.inspector h2')).toHaveText(title)
  }
  await expect(page.locator('.continue-review')).toHaveCount(0)
})

test('a rejected decision stays in review until a retry is saved', async ({ page, baseURL }) => {
  await inbox(page, baseURL!, [delivery(906, 'Confirm durable approval')])
  await page.locator('.row').filter({ hasText: 'Confirm durable approval' }).click()
  let rejected = 0
  await page.route('**/api/state', async (route) => {
    const body = route.request().postDataJSON()
    if (
      body.key === 'tasks' &&
      body.value.some((t: Task) => t.id === 906 && t.decision === 'Approved')
    ) {
      rejected++
      await route.fulfill({ status: 400, json: { error: 'Verify the job journal.' } })
    } else await route.continue()
  })
  const approve = page.getByRole('button', { name: 'Approve delivery' })
  await approve.click()
  await expect(page.locator('.decision [role=alert]')).toContainText('Verify the job journal.')
  expect(rejected).toBe(2)
  await expect(page.locator('.inspector .status')).toContainText('In review')
  await expect(page.getByLabel('Evidence', { exact: true })).toHaveValue('Verified manually.')
  await page.unroute('**/api/state')
  const read = async () =>
    (
      await (
        await page.request.post('/api/state', {
          headers: { Origin: baseURL!, 'X-Factory': '1' },
          data: {},
        })
      ).json()
    ).tasks.find((row: Task) => row.id === 906)
  expect((await read()).stage).toBe('Review')
  await approve.click()
  await expect(page.locator('.inspector')).toHaveCount(0)
  expect(await read()).toMatchObject({ decision: 'Approved', stage: 'Done' })
})

test('a slow approval cannot close a different inspector or drop its edits', async ({
  page,
  baseURL,
}) => {
  await inbox(page, baseURL!, [delivery(907, 'First delivery'), delivery(908, 'Second delivery')])
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/state', async (route) => {
    const body = route.request().postDataJSON()
    if (
      body.key === 'tasks' &&
      body.value.some((row: Task) => row.id === 907 && row.decision === 'Approved')
    )
      await pending
    await route.continue()
  })
  const open = (name: string) => page.locator('.row').filter({ hasText: name }).click()
  await open('First delivery')
  const approve = page.getByRole('button', { name: 'Approve delivery' })
  try {
    await approve.click()
    await expect(page.getByText('Saving approval…')).toBeVisible()
    await expect(approve).toBeDisabled()
    await page.getByTitle('Close session').click()
    await open('Second delivery')
    await page.getByLabel('Evidence', { exact: true }).fill('Keep my edits')
  } finally {
    release()
  }
  await expect
    .poll(async () => {
      const storage = await page.request.post('/api/state', {
        headers: { Origin: baseURL!, 'X-Factory': '1' },
        data: {},
      })
      const rows: Task[] = (await storage.json()).tasks
      return [rows.find((t) => t.id === 907)?.decision, rows.find((t) => t.id === 908)?.evidence]
    })
    .toEqual(['Approved', 'Keep my edits'])
  await expect(page.locator('.inspector h2')).toHaveText('Second delivery')
})

test('approval blockers take the reviewer to failure, checks and evidence without horizontal scroll', async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await inbox(page, baseURL!, [
    {
      ...delivery(911, 'Check cart totals'),
      entries: [
        {
          kind: 'tool',
          text: 'Run pnpm test ' + 'checkout/'.repeat(30),
          detail: 'Timeout',
          toolState: 'output-error',
        },
      ],
      evidence: '',
      acceptance: [{ text: 'Totals agree', done: false }],
    },
  ])
  await page.getByLabel('Search sessions', { exact: true }).fill('SF-911')
  await page.getByRole('button', { name: 'Open next', exact: true }).click()
  const approve = page.getByRole('button', { name: 'Approve delivery' })
  const jump = page.locator('.review-blocker')
  await expect(approve).toBeDisabled()
  await jump.click()
  await expect(page.getByLabel('Failure disposition')).toBeFocused()
  await page.keyboard.type('Retried in isolation.')
  await jump.click()
  await expect(page.getByRole('checkbox', { name: 'Totals agree' })).toBeFocused()
  await page.keyboard.press('Space')
  await jump.click()
  await expect(page.getByLabel('Evidence', { exact: true })).toBeFocused()
  await page.keyboard.type('Isolated rerun passed.')
  await expect(approve).toBeEnabled()
  for (const selector of ['.delivery-scroll', '.decision']) {
    expect(
      await page.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1)
  }
})

test('the review reading column stays aligned after expansion and docking', async ({
  page,
  baseURL,
}) => {
  await inbox(page, baseURL!, [delivery(921, 'Verify the reading column')])
  await page.locator('.row').filter({ hasText: 'Verify the reading column' }).click()
  const inspector = page.locator('.inspector')
  const tab = (name: string) => inspector.getByRole('tab', { name, exact: true })
  async function checkColumns() {
    await tab('Transcript').click()
    await expect(inspector.locator('.prose-text')).toContainText('Confirmed the total.')
    const start = async (selector: string) =>
      inspector
        .locator(selector)
        .first()
        .evaluate((el) => {
          const style = getComputedStyle(el)
          return el.getBoundingClientRect().left + parseFloat(style.paddingLeft)
        })
    const heading = await start('h2')
    await expect(inspector.locator('.by')).toHaveCount(0)
    for (const selector of ['[role="tab"]', '.prose-text']) {
      expect(Math.abs((await start(selector)) - heading)).toBeLessThanOrEqual(1)
    }
    await tab('Review').click()
    await expect(inspector.locator('.delivery')).toBeVisible()
    expect(Math.abs((await start('.delivery h3')) - heading)).toBeLessThanOrEqual(1)
  }
  await checkColumns()
  await page.getByTitle('Expand session').click()
  await expect(inspector).toHaveClass(/wide/)
  await checkColumns()
  await page.getByTitle('Dock session').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await checkColumns()
})
