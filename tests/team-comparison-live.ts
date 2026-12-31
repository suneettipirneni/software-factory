// Opt-in evaluation. The pinned snapshot predates the Team fix. Do not
// put the held-out tests, current repository history or a reference patch
// into the checkout seen by the models.
import { chromium, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { startFactory } from '../server/service.ts'
import { inspectProfile } from '../server/codex/profile.ts'
import type { Ticket } from '../shared/production/contracts.ts'

if (process.argv.length !== 3 || process.argv[2] !== '--signed-in')
  throw Error(
    'Use --signed-in for a live comparison with one read-only reply and up to 32 comparison turns.',
  )
const home = mkdtempSync(join(tmpdir(), 'factory-team-regression-'))
const cwd = join(home, 'factory')
mkdirSync(cwd)
const revision = '6bb6bfa9603741eadaaca2c47939c64f66fdb3e9'
const archive = execFileSync('git', ['archive', revision], { maxBuffer: 24 * 1024 * 1024 })
execFileSync('tar', ['-xf', '-', '-C', cwd], { input: archive })
// Only this dependency is required for the two historical unit suites.
cpSync('node_modules/zod', join(cwd, 'node_modules', 'zod'), { recursive: true, dereference: true })
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8' }).trim()
git('init', '-q', '-b', 'main')
git('add', '-f', '.')
git(
  '-c',
  'user.name=Test',
  '-c',
  'user.email=test@localhost',
  'commit',
  '-qm',
  'Factory Team snapshot',
)
const base = git('rev-parse', 'HEAD')
console.log({ home, base, revision })
const verify = 'node --test tests/channel-ask.test.ts tests/team-feed.test.ts'
const report =
  'Stop duplicate agent answers in Team. When a direct message repeats an earlier finding, I see it twice in chat and in Team inbox, even after reload. Keep distinct findings, pinned messages and blockers visible. Preserve channel behavior.'
const skills = {
  'Design principles':
    'Use the existing Team workflow and preserve the original message history. Never infer links across jobs or profiles.',
  'Project goals': 'Keep Team chat and the inbox consistent, with each distinct answer shown once.',
  'Empirical research':
    'Add a regression to the existing focused suites. Preserve all existing assertions.\n' + verify,
}
expect((await inspectProfile(cwd, 'codex')).phase).toBe('signed-in')
process.env.FACTORY_DB = join(home, 'team.sqlite')
process.env.FACTORY_PROJECTS = ''
const app = await startFactory(cwd, 0, resolve('dist'), 'codex')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(20000)
const shot = (name: string) => page.screenshot({ path: join(home, name + '.png') })
const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
let last = ''
let ticket: Ticket | undefined
const actions: string[] = []
const start = performance.now()
let submitted = start
const elapsed = () => Math.round(performance.now() - submitted)
page.on('request', (req) => {
  if (req.url().endsWith('/api/production')) {
    const { action } = req.postDataJSON()
    if (action.type !== 'read') actions.push(action.type)
  }
})
page.on('response', async (res) => {
  if (!res.url().endsWith('/api/production') || !res.ok()) return
  const data = await res.json().catch(() => null)
  const current: Ticket | undefined = data?.tickets?.[0]
  if (!current) return
  ticket = current
  const status = [current.phase, current.progress, current.error].filter(Boolean).join(' · ')
  if (status !== last) {
    last = status
    console.log(elapsed(), status)
  }
})
try {
  await page.goto(app.url)
  // One-time setup, before the operator reports anything.
  await page.getByTitle('Knowledge', { exact: true }).click()
  await click('Project skills')
  for (const [name, value] of Object.entries(skills))
    await page.getByLabel(name, { exact: true }).fill(value)
  await click('Save skills')
  await expect(page.getByText('Configured', { exact: true })).toBeVisible()
  await page.getByTitle('Team', { exact: true }).click()
  console.log('One-time setup (automated ms)', elapsed())
  const typed = performance.now()
  await page.getByLabel('Team message', { exact: true }).fill(report)
  const composer = page.getByLabel('Team message', { exact: true })
  await composer.press('Enter')
  await expect(page.getByRole('button', { name: 'Yes, go ahead', exact: true })).toBeEnabled({
    timeout: 240000,
  })
  await shot('brief')
  submitted = performance.now()
  console.log('Report to offer (automated ms)', Math.round(submitted - typed))
  await composer.fill('Yes, please!')
  await composer.press('Enter')
  await expect.poll(() => ticket?.phase, { timeout: 20000 }).toBe('researching')
  expect(ticket?.verify).toBe(verify)
  expect(ticket?.claim).toContain(report)
  expect(ticket?.conversational).toBe(true)
  await shot('running')
  await expect
    .poll(() => ticket?.phase, { timeout: 2400000, intervals: [1000] })
    .not.toMatch(/researching|building/)
  const finished = elapsed()
  console.log({ actions, waitMs: finished })
  expect(actions).toEqual(['skills', 'intake'])
  if (!ticket) throw Error('Missing comparison')
  writeFileSync(
    join(home, 'outcome.json'),
    JSON.stringify({ revision, base, actions, waitMs: finished, ticket }, null, 2),
  )
  await shot('team')
  expect(ticket.phase, last).toMatch(/^(queued|choice)$/)
  for (const comparison of [ticket.research, ticket.result]) {
    if (!comparison) throw Error(last)
    console.log({
      verdict: comparison.verdict,
      rounds: comparison.rounds,
      checks: comparison.evidence.length,
      models: [...new Set(comparison.evidence.map((e) => e.model))],
    })
  }
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Waiting on you' })).toBeVisible()
  await shot('reloaded')
} catch (error) {
  await shot('failure')
  console.error((await page.locator('body').innerText()).slice(-1100))
  throw error
} finally {
  await browser.close()
  app.close()
  expect(git('rev-parse', 'HEAD')).toBe(base)
  expect(git('status', '--porcelain')).toBe('')
}
