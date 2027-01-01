import { test, expect } from '@playwright/test'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { startFactory } from '../server/service'
import type { Goal } from '../shared/loops'

test('reopening a decision draft after restart requires choosing the current question', async ({
  browser,
}) => {
  test.setTimeout(60000)
  const root = await realpath(await mkdtemp(join(tmpdir(), 'factory-answer-')))
  const { FACTORY_DB, FACTORY_PROJECTS } = process.env
  process.env.FACTORY_DB = join(root, 'journal.sqlite')
  process.env.FACTORY_PROJECTS = ''
  let server: Awaited<ReturnType<typeof startFactory>> | undefined
  let answers = 0
  async function open() {
    server = await startFactory(root, 0, resolve('dist'), resolve('tests/fixtures/codex'))
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
    page.on('request', (r) => {
      if (r.url().endsWith('/api/goals') && r.postDataJSON()?.action === 'answer-blocker') answers++
    })
    await page.goto(server.url)
    await page.getByTitle('Team', { exact: true }).click()
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    const question = () =>
      page
        .getByRole('region', { name: 'Waiting on you' })
        .getByRole('button', { name: /Question .*Round each line/ })
        .click({ timeout: 18000 })
    return { page, click, question, editor: page.getByLabel('Team message', { exact: true }) }
  }
  try {
    await writeFile(join(root, 'README.md'), '# Checkout')
    const first = await open()
    await first.editor.fill('Review invoice rounding')
    await first.click('Post')
    await first.click('Plan goal')
    await first.page.getByRole('button', { name: 'Delivery options' }).click()
    await first.page.getByRole('button', { name: 'Use standard delivery' }).click()
    await first.page.getByLabel('Goal title').fill('Resolve tax policy')
    await first.page.getByLabel('Desired result').fill('Review rounding rules')
    await first.page.getByLabel('Success criteria').fill('Consistent tax')
    await first.click('Start goal')
    await first.question()
    const answer = 'Round once at the end.'
    await first.editor.fill(answer)
    await expect(first.page.getByRole('button', { name: 'Answer & retry' })).toBeEnabled()
    await first.page.evaluate(() =>
      (window as unknown as { __factoryFlushWrites: () => Promise<void> }).__factoryFlushWrites(),
    )
    await first.page.close()
    server?.close()
    const { page, click, question, editor } = await open()
    await question()
    await expect(editor).toHaveText(answer)
    await expect(page.getByRole('button', { name: 'Answer & retry' })).toHaveCount(0)
    await expect(page.getByLabel('Delivery question')).toContainText(
      'Round each line or the final invoice?',
    )
    await expect(page.getByRole('button', { name: 'Post only' })).toBeVisible()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'answer-restored.png') })
    await click('Use draft for this question')
    expect(answers).toBe(0)
    const final = page.waitForResponse(
      async (r) => {
        if (!r.url().endsWith('/api/goals') || !r.ok()) return false
        const [goal] = (await r.json()) as Goal[]
        return goal?.status === 'review'
      },
      { timeout: 25000 },
    )
    await click('Answer & retry')
    await expect(editor).toHaveText('')
    const [goal] = (await (await final).json()) as Goal[]
    expect(goal.steps.map((s) => [s.role, s.cycle])).toEqual([
      ...['Lead', 'Builder', 'Builder', 'Tester', 'Reviewer'].map((role) => [role, 1]),
      // The fixture Reviewer asks for a missing test before accepting.
      ...['Builder', 'Tester', 'Reviewer'].map((role) => [role, 2]),
    ])
    expect(goal.steps[2].prompt).toContain(answer)
    expect(goal.guides).toHaveLength(1)
    expect(answers).toBe(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'answer-retried.png') })
    await page.close()
  } finally {
    server?.close()
    if (FACTORY_DB === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = FACTORY_DB
    if (FACTORY_PROJECTS === undefined) delete process.env.FACTORY_PROJECTS
    else process.env.FACTORY_PROJECTS = FACTORY_PROJECTS
    await rm(root, { recursive: true, force: true })
  }
})
