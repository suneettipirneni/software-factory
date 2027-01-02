// Cross-page WCAG smoke using disposable state and local fixtures.
// Run pnpm test:accessibility after a build.
const { chromium, expect } = require('@playwright/test')
const { default: AxeBuilder } = require('@axe-core/playwright')
const { startFactory } = require('../server/service.ts')
const { initialTasks } = require('../src/tasks/data.ts')
const { tmpdir } = require('node:os')
const { mkdtempSync, realpathSync, rmSync, writeFileSync, mkdirSync } = require('node:fs')
const { join, resolve } = require('node:path')
const assert = require('node:assert/strict')
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-a11y-')))
const dist = resolve(process.argv[2] || 'dist')
const evidence = process.env.FACTORY_EVIDENCE
const start = Date.now()
const journal = ['# Workspace accessibility · Local fixture · ' + new Date(start).toISOString()]
const record = (line) => journal.push(((Date.now() - start) / 1000).toFixed(1) + 's · ' + line)
let out
const issues = []
let browser, service
const widths = [1440, 320]
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
let count = 0
async function scan(page, name) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 320 ? 740 : 870 })
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    })
    const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze()
    const problems = violations.map((v) => ({
      id: v.id,
      targets: v.nodes.map((n) => n.target),
      why: v.nodes[0]?.failureSummary,
    }))
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (overflow > 0) problems.push({ id: 'horizontal overflow', overflow })
    for (const dialog of await page.getByRole('dialog').all()) {
      const excess = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)
      if (excess > 0) problems.push({ id: 'dialog overflow', excess })
    }
    if (problems.length) issues.push({ name, width, problems })
    if (out) {
      const file = name.replace(/[^\w-]+/g, '-') + '-' + width + '.png'
      await page.screenshot({ path: join(out, file) })
      record(
        '[' +
          name +
          ' at ' +
          width +
          'px](' +
          file +
          ') ' +
          (problems.map((p) => p.id).join(', ') || 'passed'),
      )
    }
    count++
    console.log(name, width, problems.map((p) => p.id).join(', ') || 'passed')
  }
  await page.setViewportSize({ width: 1440, height: 870 })
}
async function main() {
  if (evidence) {
    mkdirSync(evidence, { recursive: true })
    out = mkdtempSync(join(evidence, 'accessibility-'))
    console.log(out)
  }
  writeFileSync(join(temp, 'README.md'), '# Local sample\n')
  process.env.FACTORY_DB = ':memory:'
  process.env.FACTORY_PROJECTS = ''
  service = await startFactory(temp, 0, dist, resolve('tests/fixtures/codex'))
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 870 },
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const origin = new URL(service.url).origin
  const saved = await page.request.post(origin + '/api/state', {
    headers: { Origin: origin, 'X-Factory': '1' },
    data: { key: 'tasks', value: initialTasks },
  })
  assert.ok(saved.ok())
  await page.goto(service.url)
  await page.getByTitle('Toggle navigation labels').click()
  await page.getByTitle('Factory floor', { exact: true }).click()
  await page.locator('.floor.ready').waitFor()
  const rail = page.locator('nav.rail')
  const pages = await rail
    .locator('.nav-group button[title]')
    .evaluateAll((rows) =>
      rows
        .map((row) => row.title)
        .filter((title) => !['Settings', 'Workspace details'].includes(title)),
    )
  assert.ok(
    pages.includes('GitHub') && pages.includes('Team') && pages.length >= 21,
    JSON.stringify(pages),
  )
  const go = async (name) => {
    await rail.getByTitle(name, { exact: true }).click()
    await expect(page).toHaveTitle(name + ' · Software Factory')
    await page
      .locator('.view[data-view="' + name + '"] > *')
      .first()
      .waitFor({ state: 'attached' })
    await expect(page.locator('.view[data-view="' + name + '"]')).toHaveCSS('opacity', '1')
  }
  const panels = new Map([
    ['Map', ['Topology', 'Linked', 'Shared paths']],
    ['Reports', ['Write', 'Preview', 'Queue', 'Combine']],
    ['Friction', ['Open', 'Resolved']],
  ])
  for (const name of pages) {
    await go(name)
    await scan(page, name)
    const names = panels.get(name)
    if (!names) continue
    const first = page.getByRole('tab', { name: names[0], exact: true })
    await first.focus()
    for (const label of names) {
      const tab = page.getByRole('tab', { name: label, exact: true })
      if (label !== names[0]) await page.keyboard.press('ArrowRight')
      await expect(tab).toBeFocused()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('tabpanel', { name: label, exact: true })).toBeVisible()
      if (label !== names[0]) await scan(page, name + ' ' + label)
    }
    await page.keyboard.press('ArrowRight')
    await expect(first).toBeFocused()
  }
  await go('GitHub')
  await page.route('**/api/github', (route) =>
    route.fulfill({
      json: {
        repo: 'acme/ledger',
        issues: [],
        runs: [],
        unavailable: [],
        pulls: [
          {
            title: 'Fix rounding errors',
            number: 45,
            url: 'https://github.com/acme/ledger/pull/45',
            updatedAt: '2026-12-01T00:00:00Z',
            labels: [],
            author: null,
            state: 'OPEN',
            headRefName: 'fix',
            baseRefName: 'main',
            headRefOid: 'a'.repeat(40),
            body: 'Investigate the rounding rule.',
          },
        ],
      },
    }),
  )
  await page.getByLabel('GitHub repository').fill('https://github.com/acme/ledger/pull/45')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await click('Open item')
  await page.getByText('Fix rounding errors').waitFor()
  await scan(page, 'Exact PR')
  await click('Discuss in Team')
  await click('Quote description')
  await scan(page, 'Share form')
  await click('Post to Team')
  await page.getByRole('region', { name: 'GitHub snapshot acme/ledger #45' }).waitFor()
  await scan(page, 'Shared topic')
  await click('Discuss thread')
  await page.getByLabel('Discussion topic').waitFor()
  await scan(page, 'Discussion preview')
  await page.keyboard.press('Escape')
  await rail.getByTitle('Workspace details').click()
  await page.getByRole('region', { name: 'Workspace storage' }).waitFor()
  await scan(page, 'Workspace storage')
  await page.keyboard.press('Escape')
  await go('GitHub')
  await page.getByLabel('GitHub repository').fill('acme/ledger')
  await click('Connect')
  for (const name of ['Pull requests', 'Issues', 'Actions']) {
    const tab = page.getByRole('tab', { name })
    await tab.click()
    await expect(page.getByRole('tabpanel', { name })).toBeVisible()
    await scan(page, name)
  }
  assert.deepEqual(errors, [])
  console.log(count, 'checks,', issues.length, 'with violations')
  if (issues.length) process.exitCode = 1
  else record('Workflow complete.')
}
main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await browser?.close()
    service?.close()
    rmSync(temp, { recursive: true, force: true })
    if (out) {
      writeFileSync(join(out, 'violations.json'), JSON.stringify(issues, null, 2))
      writeFileSync(join(out, 'JOURNAL.md'), journal.join('\n\n') + '\n')
      require('./workflow-report.cjs')(out)
    } else if (issues.length) console.error(JSON.stringify(issues))
  })
