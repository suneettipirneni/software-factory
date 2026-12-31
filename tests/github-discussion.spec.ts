import { expect, type Page } from '@playwright/test'
import { join } from 'node:path'
import { test } from './fixtures/workspace'
import type { TeamPost } from '../shared/contracts'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function shot(page: Page, name: string) {
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, name + '.png') })
}
const repo = 'engine/ledger'
const issue = 'https://github.com/' + repo + '/issues/852'
const pull = 'https://github.com/' + repo + '/pull/852'
const title = 'Prevent double refunds'
const description = 'Internal example\nKeep the refund idempotent\nDo not share this paragraph.'
async function setup(page: Page) {
  let version = 1
  const saves: TeamPost[][] = []
  const starts: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/state') && req.postDataJSON().key === 'team')
      saves.push(req.postDataJSON().value)
    if (
      req.url().endsWith('/api/start') ||
      (req.url().endsWith('/api/goals') && req.postDataJSON().action === 'start')
    )
      starts.push(req.url())
  })
  const queries: unknown[] = []
  await page.route('**/api/github', (route) => {
    const body = route.request().postDataJSON()
    queries.push(body)
    const item = {
      title,
      number: 852,
      body: description,
      labels: [],
      author: { login: 'maintainer' },
      updatedAt: '2026-12-0' + version + 'T23:59:00Z',
    }
    const data = {
      repo,
      issues: body.item?.kind === 'pull' ? [] : [{ ...item, url: issue, state: 'CLOSED' }],
      pulls:
        body.item?.kind === 'issues'
          ? []
          : [
              {
                ...item,
                url: pull,
                headRefOid: String(version).repeat(40),
                state: 'OPEN',
                additions: 8,
                deletions: 2,
                headRefName: 'fix/duplicate',
                baseRefName: 'main',
              },
            ],
      runs: [],
      unavailable: [],
    }
    return route.fulfill({ json: data })
  })
  await page.goto('/')
  await page.getByTitle('GitHub', { exact: true }).click()
  return { saves, starts, queries, advance: () => version++ }
}
async function inspect(page: Page, url: string) {
  await page.getByLabel('GitHub repository').fill(url)
  await button(page, 'Open item').click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
}
test('exact pull request → quote → Team → refreshed revision in the same thread', async ({
  page,
}) => {
  const { saves, starts, queries, advance } = await setup(page)
  await inspect(page, pull)
  expect(queries).toEqual([{ repo, item: { kind: 'pull', number: 852 } }])
  await shot(page, '01-pull')
  await button(page, 'Discuss in Team').click()
  await page
    .getByLabel('Message', { exact: true })
    .fill('Check duplicate delivery before approving.')
  await button(page, 'Quote description').click()
  const source = page.getByLabel('GitHub description')
  await source.evaluate((el: HTMLTextAreaElement) =>
    el.setSelectionRange(el.value.indexOf('Keep'), el.value.lastIndexOf('\n')),
  )
  await button(page, 'Use selected text').click()
  await expect(page.locator('blockquote')).toHaveText('Keep the refund idempotent')
  await button(page, 'Quote description').click()
  await shot(page, '02-share')
  await page.setViewportSize({ width: 320, height: 750 })
  const modal = page.getByRole('dialog')
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await shot(page, '03-share-320')
  await button(page, 'Quote description').click()
  await source.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 0))
  await button(page, 'Use selected text').click()
  await expect(button(page, 'Post to Team')).toBeDisabled()
  await expect(button(page, 'Post to Team')).toBeInViewport()
  await expect(source).toBeFocused()
  await shot(page, '03-replace-320')
  await button(page, 'Keep previous quote').click()
  await expect(button(page, 'Post to Team')).toBeEnabled()
  await button(page, 'Post to Team').click()
  const card = page.getByRole('region', { name: 'GitHub snapshot ' + repo + ' #852' })
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('11111111')
  await expect(page.getByText(/Keep the refund idempotent/).first()).toBeVisible()
  await expect.poll(() => saves.length).toBeGreaterThan(0)
  const root = saves.at(-1)![0]
  expect(root.channel).toBe('review')
  expect(root.body).toContain(pull)
  expect(root.body).not.toMatch(/Internal example|Do not share/)
  expect(root.github?.head).toBe('1'.repeat(40))
  await shot(page, '04-thread-320')
  await page.setViewportSize({ width: 1300, height: 860 })
  await button(page, 'Plan goal').first().click()
  await expect(modal).toContainText('Check duplicate delivery')
  await expect(modal).not.toContainText('Do not share')
  await shot(page, '05-plan')
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  advance()
  await button(page, 'View latest in GitHub').click()
  await button(page, 'Share update').click()
  await expect(modal).toContainText('11111111 → 22222222')
  await page.getByLabel('Message', { exact: true }).fill('Recheck the revised head.')
  await button(page, 'Post update').click()
  await expect(card).toHaveCount(2)
  await expect(card.last()).toContainText('22222222')
  await expect.poll(() => saves.at(-1)?.length).toBe(2)
  expect(saves.at(-1)![1].parent).toBe(root.id)
  expect(saves.at(-1)![0]).toEqual(root)
  await shot(page, '06-team')
  await page.reload()
  await page.getByTitle('GitHub', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Team discussions' })).toContainText(title)
  await shot(page, '07-linked')
  await button(page, 'Load latest ' + repo + ' #852').click()
  await expect(page.getByText('Snapshot matches')).toBeVisible()
  await expect(button(page, 'Share update')).toHaveCount(0)
  await button(page, 'Open Team thread').click()
  await expect(card).toHaveCount(2)
  expect(starts).toEqual([])
})
test('invalid locator, closed issue, cancel, browse and repository switch keep sharing scoped', async ({
  page,
}) => {
  const { queries, starts, saves } = await setup(page)
  const input = page.getByLabel('GitHub repository')
  await input.fill('https://invalid.example/' + repo + '/issues/852')
  await input.press('Enter')
  await expect(page.getByText(/Enter owner\/repository/)).toBeVisible()
  expect(queries).toHaveLength(0)
  await inspect(page, issue)
  await expect(page.getByText('closed', { exact: true })).toBeVisible()
  await button(page, 'Discuss in Team').click()
  await page.getByLabel('Message', { exact: true }).fill('Not for sharing')
  await button(page, 'Cancel').click()
  await button(page, 'Discuss in Team').click()
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('')
  await button(page, 'Post to Team').click()
  await button(page, 'View latest in GitHub').click()
  await button(page, 'Browse repository').click()
  await button(page, 'Open Team thread').waitFor()
  await expect(page.getByRole('tabpanel', { name: 'Issues' })).toBeVisible()
  await page.getByRole('tab', { name: 'Pull requests' }).click()
  await expect(page.getByRole('tabpanel', { name: 'Pull requests' })).toBeVisible()
  await expect(button(page, 'Discuss in Team')).toBeEnabled()
  await input.fill('other/ledger')
  await expect(button(page, 'Discuss in Team')).toBeDisabled()
  expect(saves.at(-1)![0].body).toBe(issue)
  expect(saves.at(-1)![0].channel).toBe('engineering')
  expect(starts).toEqual([])
})

test('existing topic is the root for both read-only speakers and the local reply draft stays private', async ({
  page,
}) => {
  const { starts, saves } = await setup(page)
  const calls: Array<{
    access: string
    prompt: string
    session: { handoff: { discussion: string; from: string } }
  }> = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/start')) calls.push(req.postDataJSON())
  })
  await inspect(page, issue)
  await button(page, 'Discuss in Team').click()
  await page.getByLabel('Message', { exact: true }).fill('Review duplicate delivery.')
  await button(page, 'Post to Team').click()
  await page.getByLabel('Team message').fill('Existing thread evidence')
  await button(page, 'Post').click()
  await page.getByLabel('Team message').fill('Private unfinished draft')
  await button(page, 'Discuss thread').click()
  const topic = page.getByLabel('Discussion topic')
  await expect(topic).toHaveValue(/Existing thread evidence/)
  await expect(topic).not.toHaveValue(/Private unfinished/)
  await expect(topic).not.toBeEditable()
  await shot(page, '08-agents')
  await page.setViewportSize({ width: 320, height: 740 })
  const preview = page.getByRole('dialog', { name: 'Discuss thread' })
  await expect.poll(() => preview.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await shot(page, '08-agents-320')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByLabel('Turn limit').click()
  await page.getByRole('option', { name: '2', exact: true }).click()
  await button(page, 'Run 2 read-only turns').click()
  await expect(page.getByText(/Discussion finished after 2 turns/).first()).toBeVisible({
    timeout: 16000,
  })
  await expect(page.getByLabel('Team message')).toHaveText('Private unfinished draft')
  const posts = saves.at(-1)!
  const roots = posts.filter((p) => !p.parent)
  expect(roots).toHaveLength(1)
  const replies = posts.filter((p) => p.task && p.parent === roots[0].id)
  expect(replies.map((p) => p.author)).toEqual(['Builder', 'Reviewer'])
  expect(starts).toHaveLength(2)
  expect(calls.map((c) => c.session.handoff.from)).toEqual(['You', 'Builder'])
  for (const call of calls) {
    expect(call.access).toBe('read-only')
    expect(call.session.handoff.discussion).toBe(roots[0].id)
    expect(call.prompt).toContain(issue)
    expect(call.prompt).toContain('Existing thread evidence')
    expect(call.prompt).not.toMatch(/Private unfinished|Do not share|Prevent double refunds/)
  }
  await shot(page, '09-replies')
})
