import { expect, type Locator } from '@playwright/test'
import { join } from 'node:path'
import { test } from './fixtures/workspace'
import { initialTasks } from '../src/tasks/data'

async function edges(view: Locator, fraction: number, expected: string[]) {
  await view.evaluate((el, fraction) => {
    el.scrollTo({
      left: fraction * (el.scrollWidth - el.clientWidth),
      top: fraction * (el.scrollHeight - el.clientHeight),
      behavior: 'instant',
    })
  }, fraction)
  await expect
    .poll(() =>
      view.evaluate((el) => {
        const css = getComputedStyle(el)
        if (css.maskImage === 'none') return ['no mask']
        return ['t', 'b', 's', 'e'].filter(
          (edge) => css.getPropertyValue('--scroll-fade-' + edge) !== '0px',
        )
      }),
    )
    .toEqual(expected)
}

test('scroll fades track hidden edges and adapt to compact Team navigation', async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 1200, height: 385 })
  const headers = { Origin: baseURL!, 'X-Factory': '1' }
  const { project } = await (await page.request.post('/api/info', { headers, data: {} })).json()
  const posts = Array.from({ length: 24 }, (_, i) => ({
    id: String(i),
    repo: project,
    author: 'You',
    channel: 'general',
    created: Date.now() - 60000 + i,
    body: 'Review the cache change for build ' + (i + 1),
  }))
  expect(
    (await page.request.post('/api/state', { headers, data: { key: 'team', value: posts } })).ok(),
  ).toBeTruthy()
  const response = await page.request.post('/api/state', {
    headers,
    data: {
      key: 'tasks',
      value: Array.from({ length: 24 }, (_, i) => ({
        ...initialTasks[0],
        id: 500 + i,
        stage: 'Review',
      })),
    },
  })
  expect(response.ok()).toBeTruthy()
  await page.goto('/')
  const rail = page.locator('.rail-links')
  await expect(rail).toBeVisible()
  await edges(rail, 0, ['b'])
  await edges(rail, 0.5, ['t', 'b'])
  await edges(rail, 1, ['t'])
  await page.setViewportSize({ width: 1200, height: 1100 })
  await edges(rail, 0, [])
  await page.setViewportSize({ width: 1200, height: 480 })
  await page.getByTitle('Sessions', { exact: true }).click()
  const table = page.locator('.tasks [data-slot="table-container"]')
  await edges(table, 0.5, ['b'])
  await edges(table, 1, [])
  await page.getByTitle('Team', { exact: true }).click()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 320, height: 780 })
  const chat = page.locator('.team-conversation .scroll-fade-y')
  await expect(chat).toContainText('Review the cache change')
  await edges(chat, 1, ['t'])
  await edges(chat, 0.5, ['t', 'b'])
  const channels = page.locator('.team-channels')
  await edges(channels, 0, [])
  await channels.getByRole('button', { name: 'Channels', exact: true }).click()
  await edges(channels, 0, ['b'])
  await edges(channels, 0.5, ['t', 'b'])
  await edges(channels, 1, ['t'])
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'scroll-team-320.png') })
})
