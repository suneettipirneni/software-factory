// Exercise the local production server in fresh contexts without a Codex account.
const { chromium, expect } = require('@playwright/test')
const { mkdtempSync, realpathSync, rmSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { initialTasks } = require('../src/tasks/data.ts')
const { startFactory } = require('../server/service.ts')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-startup-')))
const evidence = mkdtempSync(join(process.env.FACTORY_EVIDENCE || tmpdir(), 'startup-'))
console.log('Evidence', evidence)
process.env.FACTORY_PROJECTS = ''
process.env.FACTORY_DB = ':memory:'

function observe() {
  performance.setResourceTimingBufferSize(2000)
  const result = { longTasks: [], shifts: [], paint: 0 }
  window.startup = result
  for (const type of ['longtask', 'layout-shift', 'largest-contentful-paint']) {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (type === 'longtask') result.longTasks.push(Math.round(entry.duration))
        if (type === 'layout-shift' && !entry.hadRecentInput) result.shifts.push(entry.value)
        if (type === 'largest-contentful-paint') result.paint = Math.round(entry.startTime)
      }
    }).observe({ type, buffered: true })
  }
  const observer = new MutationObserver(() => {
    if (!result.shell && document.querySelector('.new'))
      result.shell = Math.round(performance.now())
    if (document.querySelector('.floor.ready')) {
      result.scene = Math.round(performance.now())
      observer.disconnect()
    }
  })
  observer.observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  })
}
async function sample(browser, url, index) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
    reducedMotion: 'reduce',
  })
  try {
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const saved = await page.request.post(url + '/api/state', {
      headers: { Origin: url, 'X-Factory': '1' },
      data: { key: 'tasks', value: initialTasks },
    })
    expect(saved.ok()).toBe(true)
    await page.addInitScript(observe)
    await page.goto(url)
    await page.locator('.floor.ready').waitFor({ timeout: 30000 })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const data = await page.evaluate(() => {
      const assets = performance
        .getEntriesByType('resource')
        .filter((e) => e.name.includes('/assets/'))
        .map((e) => ({
          file: new URL(e.name).pathname.split('/').pop(),
          bytes: e.decodedBodySize,
          start: Math.round(e.startTime),
          end: Math.round(e.responseEnd),
        }))
      const scripts = assets.filter((e) => e.file.endsWith('.js'))
      return {
        ...window.startup,
        firstPaint: Math.round(
          performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
        ),
        assets,
        scripts: scripts.length,
        jsBytes: scripts.reduce((n, e) => n + e.bytes, 0),
      }
    })
    if (!index) {
      writeFileSync(join(evidence, 'accessibility.txt'), await page.locator('body').ariaSnapshot())
      await page.screenshot({ path: join(evidence, 'floor.png') })
    }
    const started = await page.evaluate(() => performance.now())
    await page.locator('.session-row').first().click()
    await expect(page.locator('.inspector .log')).toContainText('Google', { timeout: 15000 })
    data.openTranscript = Math.round((await page.evaluate(() => performance.now())) - started)
    if (!index) await page.screenshot({ path: join(evidence, 'transcript.png') })
    expect(errors).toEqual([])
    return data
  } finally {
    await page.close()
  }
}
async function main() {
  let server, browser
  try {
    server = await startFactory(root, 0, resolve('dist'), resolve('tests/fixtures/codex'))
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
    const samples = []
    for (let i = 0; i < 3; i++) {
      const data = await sample(browser, server.url, i)
      samples.push(data)
      const { assets, ...summary } = data
      console.log(JSON.stringify(summary))
      writeFileSync(join(evidence, 'samples.json'), JSON.stringify(samples, null, 2))
    }
  } finally {
    await browser?.close()
    server?.close()
    rmSync(root, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
