import { expect, type Page } from '@playwright/test'
import { join } from 'node:path'
import { test } from './fixtures/workspace'
import type { GoalInput } from '../shared/loops'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function shot(page: Page, name: string) {
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
}
async function post(page: Page, body: string) {
  await page.getByLabel('Team message').fill(body)
  await button(page, 'Post').click()
  await expect(page.getByLabel('Team message')).toHaveText('')
}
async function draft(page: Page) {
  await page.getByLabel('Goal title').fill('Verify rounding')
  await page.getByLabel('Desired result').fill('Inspect the pricing policy.')
  await page.getByLabel('Success criteria').fill('Discounts stay within range')
  await page.getByRole('switch', { name: 'Review Builder handoffs' }).click()
}
test('lost Team start acknowledgement recovers one delivery, with a return route and source isolation', async ({
  page,
}) => {
  const starts: { input: GoalInput; requestId: string }[] = []
  let release!: () => void
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  let recovering = false
  await page.route('**/api/goals', async (route) => {
    const body = route.request().postDataJSON()
    if (body.action === 'start') {
      starts.push(body)
      if (starts.length === 1) {
        const response = await route.fetch()
        expect(response.ok()).toBeTruthy()
        recovering = true
        await waiting
        return route.abort()
      }
      recovering = false
    }
    if (recovering && body.action === 'list') return route.abort()
    return route.continue()
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await post(page, 'Root observation')
  await button(page, 'Reply').click()
  await post(page, 'Boundary case')
  await post(page, 'Off-topic reply')
  await button(page, 'Plan goal').nth(1).click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await page.getByRole('checkbox', { name: /Root observation/ }).click()
  await draft(page)
  const start = button(page, 'Start goal')
  await expect(start).toBeInViewport()
  await shot(page, 'goal-draft')
  await page.setViewportSize({ width: 320, height: 720 })
  await expect(start).toBeInViewport()
  const modal = page.getByRole('dialog')
  expect(await modal.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBeTruthy()
  await shot(page, 'goal-draft-320')
  try {
    await start.click()
    await expect(page.getByLabel('Goal title')).toBeDisabled()
  } finally {
    release()
  }
  await expect(button(page, 'Retry start')).toBeVisible()
  await expect(page.getByLabel('Goal title')).toBeDisabled()
  await button(page, 'Retry start').click()
  const reply = page.getByRole('article', { name: 'Delivery · Verify rounding' })
  await expect(reply).toContainText('Builder approval needed', { timeout: 18000 })
  expect(starts).toHaveLength(2)
  expect(starts[1]).toEqual(starts[0])
  expect(starts[0].input.source?.messages.map((m) => m.body)).toEqual([
    'Root observation',
    'Boundary case',
  ])
  await expect(reply.getByRole('progressbar')).toHaveAttribute('aria-valuenow', /\d+/)
  expect(await reply.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBeTruthy()
  await button(page, 'Agent handoffs · 1').click()
  await expect(page.getByRole('list', { name: 'Delivery assignments' })).toContainText('You → Lead')
  await shot(page, 'goal-reply-320')
  await reply.getByRole('button', { name: 'Review handoff' }).click()
  await expect(page.locator('.builder-handoff')).toBeVisible()
  await button(page, 'Return to source thread').click()
  await expect(reply).toBeFocused()
  await page.setViewportSize({ width: 1360, height: 900 })
  await reply.getByRole('button', { name: 'Open goal' }).click()
  await expect(page.locator('.goal-layout h2')).toHaveText('Verify rounding')
  await button(page, 'Open source thread').click()
  await expect(reply).toHaveCount(1)
  await expect(page.locator('.team-message[data-jump=true]')).toContainText('Boundary case')
  const rail = reply.locator('..').locator('.reply-rail')
  await expect(rail).toBeVisible()
  const avatar = page.locator('.team-message.reply > .portrait').first()
  expect(Math.abs((await avatar.boundingBox())!.x - (await reply.boundingBox())!.x)).toBeLessThan(3)
  await post(page, 'Check the equal-price case too.')
  await expect(reply.locator('..')).toHaveAttribute('data-continues', 'true')
  await expect
    .poll(() =>
      rail.evaluate((el) => {
        const next = el.parentElement?.nextElementSibling?.querySelector('.reply-rail')
        if (!next) return false
        const a = el.getBoundingClientRect()
        const b = next.getBoundingClientRect()
        return Math.abs(a.bottom - b.top) < 1 && a.x === b.x
      }),
    )
    .toBe(true)
  await shot(page, 'goal-reply')
  const approvals = page.getByRole('region', { name: 'Waiting on you' })
  await approvals.getByRole('button', { name: /Approval .*Verify rounding/ }).click()
  await expect(page.locator('.builder-handoff')).toBeVisible()
  await shot(page, 'waiting-approval')
})
test('oversize post requires explicit selection and never autofills excluded text into the title', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await post(page, 'Excluded ' + 'x'.repeat(8100) + 'Chosen clause')
  await button(page, 'Plan goal').click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  await expect(page.getByLabel('Goal title')).toHaveValue('')
  await draft(page)
  await button(page, 'Start goal').click()
  await expect(page.getByRole('alert')).toContainText('8,000')
  const excerpt = page.getByLabel('Choose source excerpt')
  await excerpt.selectText()
  await excerpt.press('ArrowRight')
  for (const _ of 'Chosen clause') await excerpt.press('Shift+ArrowLeft')
  await button(page, 'Use selection').click()
  await expect(page.getByRole('status').filter({ hasText: 'Selected excerpt' })).toContainText(
    'Chosen clause',
  )
  await button(page, 'Start goal').click()
  await expect(page.getByRole('article', { name: 'Delivery · Verify rounding' })).toContainText(
    'Builder approval needed',
    { timeout: 16000 },
  )
  await button(page, 'Review handoff').click()
  await button(page, 'Full prompt').click()
  await expect(page.getByLabel('Full Builder prompt')).toContainText('Chosen clause')
  await expect(page.getByLabel('Full Builder prompt')).not.toContainText('Excluded')
})

test('curate two precise excerpts, reuse text in goal fields and verify the gated prompt', async ({
  page,
}) => {
  const requests: GoalInput[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/goals') && req.postDataJSON().action === 'start')
      requests.push(req.postDataJSON().input)
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await post(page, 'Private root note. Fix the cart.')
  await button(page, 'Reply').click()
  await post(page, 'Private advice. ' + 'x'.repeat(8030) + 'Keep totals stable.')
  await post(page, 'Excluded third message.')
  await button(page, 'Plan goal').first().click()
  await page.getByRole('button', { name: 'Delivery options' }).click()
  await page.getByRole('button', { name: 'Use standard delivery' }).click()
  const dialog = page.getByRole('dialog')
  const choose = dialog.getByRole('button', { name: 'Choose excerpt', exact: true })
  async function selectTail(label: string, text: string) {
    const field = dialog.getByLabel(label, { exact: true })
    await field.selectText()
    await field.press('ArrowRight')
    for (const _ of text) await field.press('Shift+ArrowLeft')
    await button(page, 'Use selection').click()
  }
  await choose.first().click()
  await selectTail('Choose source excerpt', 'Fix the cart.')
  await button(page, 'Add to result').click()
  await expect(page.getByLabel('Desired result')).toHaveValue('Fix the cart.')
  await choose.first().click()
  await button(page, 'Use selection').click()
  await expect(dialog.getByRole('alert')).toContainText('Highlight')
  await selectTail('Choose excerpt from You', 'Keep totals stable.')
  await dialog.getByRole('button', { name: 'Add criterion' }).last().click()
  await expect(page.getByLabel('Success criteria')).toHaveValue('Keep totals stable.')
  await expect(dialog.getByText('Added to success criteria')).toBeVisible()
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByLabel('Success criteria')).toHaveValue('')
  await expect(page.getByLabel('Desired result')).toHaveValue('Fix the cart.')
  await dialog.getByRole('button', { name: 'Add criterion' }).last().click()
  await page.getByLabel('Goal title').fill('Cart consistency')
  await page.getByRole('switch', { name: 'Review Builder handoffs' }).click()
  await shot(page, 'team-excerpt-picker')
  await button(page, 'Start goal').click()
  await expect(page.getByRole('article', { name: 'Delivery · Cart consistency' })).toContainText(
    'Builder approval needed',
    { timeout: 16000 },
  )
  expect(requests).toHaveLength(1)
  expect(requests[0].source?.messages.map((m) => [m.body, m.excerptStart])).toEqual([
    ['Fix the cart.', 19],
    ['Keep totals stable.', 8046],
  ])
  await button(page, 'Review handoff').click()
  await button(page, 'Full prompt').click()
  const prompt = page.getByLabel('Full Builder prompt')
  await expect(prompt).toContainText('Keep totals stable.')
  await expect(prompt).toContainText('Fix the cart.')
  await expect(prompt).not.toContainText(/Private|Excluded third message|xxxxxx/)
})
