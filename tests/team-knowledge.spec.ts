import { openView } from './fixtures/openView'
import { test, expect } from '@playwright/test'
import { join } from 'node:path'
import type { TeamPost, RecordItem } from '../shared/contracts'
test('save only chosen visible Team excerpts as a project reference, then revise in Knowledge', async ({
  page,
}) => {
  const repo = 'local/knowledge-fixture'
  const root: TeamPost = {
    id: 'topic',
    repo,
    author: 'You',
    body: 'Cart rollout',
    channel: 'general',
    created: Date.UTC(2026, 11, 1),
  }
  const team = [
    root,
    {
      ...root,
      id: 'answer',
      author: 'Lin',
      task: 91,
      parent: root.id,
      body: 'Cart totals checked',
      created: root.created + 60000,
    },
    {
      ...root,
      id: 'extra',
      parent: root.id,
      author: 'Pat',
      body: 'Cart hidden detail',
      created: root.created + 120000,
    },
    { ...root, id: 'filtered', author: 'Lee', parent: root.id, body: 'Unrelated secret' },
    { ...root, id: 'outside', repo: 'outside', body: 'Cart cross-project' },
  ]
  let diskFull = true
  let library: RecordItem[] = [{ kind: 'Agents', id: 'lead', name: 'Lead', body: 'Plan' }]
  await page.route('**/api/info', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), project: repo } })
  })
  await page.route('**/api/state', (route) => {
    const data = route.request().postDataJSON()
    if (data.key === 'library') {
      if (diskFull && data.value.some((row: RecordItem) => row.kind === 'Knowledge'))
        return route.fulfill({ status: 507, json: { error: 'Disk full' } })
      library = data.value
    }
    return route.fulfill({ json: data.key ? { revision: '1' } : { tasks: [], team, library } })
  })
  for (const name of ['goals', 'notices'])
    await page.route('**/api/' + name, (route) => route.fulfill({ json: [] }))
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  await page.getByLabel('Team message').fill('Do not save this unsent draft')
  await page.getByLabel('Search messages').fill('Cart')
  await page
    .locator('.team-message')
    .filter({ hasText: 'Cart totals checked' })
    .getByRole('button', { name: 'Save to Knowledge' })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Save to Knowledge' })
  await expect(dialog).toContainText(repo)
  await expect(dialog.getByRole('checkbox')).toHaveCount(3)
  await expect(dialog.getByRole('checkbox', { name: /Include Lin/ })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: /Include Pat/ })).not.toBeChecked()
  await expect(dialog).not.toContainText('Unrelated secret')
  await dialog.getByRole('checkbox', { name: /Include You/ }).check()
  await dialog.getByLabel('Reference title').fill('Cart verification')
  await dialog.getByLabel(/Reference text from Lin/).fill('Confirm totals before launch.')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, '05-team.png') })
  await dialog.getByRole('button', { name: 'Save reference' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Save not confirmed')
  expect(library.some((row) => row.kind === 'Knowledge')).toBe(false)
  diskFull = false
  await dialog.getByRole('button', { name: 'Retry save' }).click()
  await expect(dialog).toHaveCount(0)
  const records = () => library.filter((row) => row.kind === 'Knowledge')
  await expect.poll(() => records().length).toBe(1)
  expect(records()[0]).toMatchObject({ name: 'Cart verification', repo, history: [] })
  expect(records()[0].body).toBe(
    'You · #general · 2026-12-01 00:00 UTC\nCart rollout\n\nLin · #general · 2026-12-01 00:01 UTC · SF-91\nConfirm totals before launch.',
  )
  await expect(page.getByLabel('Team message')).toHaveText('Do not save this unsent draft')
  await page.reload()
  await openView(page, 'Knowledge')
  await page.getByTitle('Manage Cart verification').click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Reference text').fill('Second revision')
  await page.getByText('Save reference', { exact: true }).click()
  await expect.poll(() => records()[0].history?.length).toBe(1)
  await page.getByRole('button', { name: 'Version history for Cart verification' }).click()
  await expect(page.getByRole('dialog')).toContainText('Current · Version 2')
})
