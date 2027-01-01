// After vite build, run node tests/team-performance.mjs [dist directory].
// Production Chromium renderer with deterministic, synthetic local API responses.
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import { checkDraftJourney } from './benchmarks/team-draft-journey.mjs'
const dist = process.argv[2] ?? 'dist'
const repo = 'local/performance'
const rootPin = 'a'.repeat(24)
const list = (length, build) => Array.from({ length }, (_, i) => build(i))
const seed = 1735689600000
const channels = ['general', 'engineering', 'review', ...list(9, (i) => 'room-' + i)]
const library = list(40, (i) => ({
  kind: 'Agents',
  id: 'agent-' + i,
  name: 'Engineer ' + i,
  body: 'Check the build',
  role: 'Builder',
}))
const team = list(6000, (i) => ({
  id: 'post-' + i,
  channel: channels[i < 5700 ? 2 + (i % 10) : i % 2],
  repo,
  author: library[i % 40].name,
  created: seed + i * 1000,
  body: 'Check the build for change ' + i + ' and confirm the regression test passes.',
}))
const issues = list(300, (i) => ({
  id: 'ISS-' + (i + 1),
  title: 'Change ' + i,
  description: 'Review this change',
  column: 'backlog',
  kind: 'task',
  priority: 'medium',
  history: [],
}))
const { channel, id, author, body, created } = team[5998]
// Extend the original benchmark with older history, keeping its measured
// destination and live tail identical for both fixture sizes.
if (process.argv.includes('--large')) {
  library.push(
    ...list(10, (i) => ({
      ...library[0],
      id: 'agent-' + (40 + i),
      name: 'Engineer ' + (40 + i),
    })),
  )
  channels.push(...list(8, (i) => 'archive-' + i))
  team.push(
    ...list(4000, (i) => ({
      ...team[0],
      id: 'archive-post-' + i,
      created: seed - (4000 - i) * 1000,
      channel: channels[12 + (i % 8)],
      author: i % 2 ? library[i % library.length].name : 'You',
      body: 'Earlier work update ' + i,
    })),
  )
  issues.length = 200
  team[5988].body = 'Inspect batch 12 at 320 and batch 12 at 1440'
}
const thread = { channel, root: id, selected: id, messages: [{ id, author, body, created }] }
const update = (seq) => ({
  seq,
  at: seed + 6000000 + seq * 1000,
  stage: 'Build',
  agent: library[seq % 40].id,
  name: library[seq % 40].name,
  role: 'Builder',
  kind: 'finding',
  text: 'Confirmed change ' + seq,
})
const ticket = {
  id: 'benchmark',
  phase: 'building',
  title: 'Review changes',
  claim: 'Verify tests',
  verify: 'node --test',
  sources: [],
  origins: [{ kind: 'team', thread }],
  worklog: list(100, update),
}
const production = {
  revision: 1,
  tickets: [ticket],
  trials: [],
  history: [],
  skills: { 'empirical-research': '' },
  landing: {
    phase: 'idle',
    base: '',
    branch: null,
    queue: [],
    active: null,
    history: [],
    returned: [],
    tip: null,
    pending: [],
    passed: [],
    command: null,
  },
}
const viewport = { width: 1440, height: 900 }
const browser = await chromium.launch({
  args: ['--single-process', '--no-zygote', '--disable-gpu'],
})
try {
  const page = await browser.newPage({ viewport })

  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  const html = readFileSync(join(dist, 'index.html'), 'utf8').replace(
    '<head>',
    '<head><meta name="factory-server">',
  )
  await page.route('**/*', (route) => {
    const { pathname, origin } = new URL(route.request().url())
    if (origin !== 'http://localhost') return route.abort()
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: html })
    if (!pathname.startsWith('/api/')) return route.fulfill({ path: join(dist, pathname) })
    const json = {
      info: { cwd: '/fixture', version: '1', rootPin, project: repo },
      state: route.request().postDataJSON()?.key
        ? { revision: '1' }
        : { tasks: [], projects: [repo], library, team },
      board: { board: { revision: 1, issues, epics: [], sprints: [] } },
    }[pathname.slice(5)]
    return json
      ? route.fulfill({ json })
      : route.fulfill({ status: 404, json: { error: 'Unavailable in fixture' } })
  })
  // Hold each production poll until the next event is ready.
  await page.addInitScript((data) => {
    const fetch = window.fetch
    let first = true
    window.fetch = async (url, opts) => {
      if (url !== '/api/production') return fetch(url, opts)
      if (first) {
        first = false
        return Response.json(data)
      }
      return new Promise((resolve) => {
        window.release = (row) => {
          delete window.release
          data.tickets[0].worklog.push(row)
          data.revision++
          const response = Response.json(data)
          window.start = performance.now()
          resolve(response)
        }
      })
    }
  }, production)
  await page.goto('http://localhost/#root=' + rootPin + '&team=1')
  const input = page.getByLabel('Team message', { exact: true })
  await input.waitFor({ timeout: 30000 }).catch(async (e) => {
    console.error((await page.locator('body').innerText()).slice(0, 800))
    throw e
  })
  await page.locator('[data-message-id="work-benchmark-99"]').waitFor({ timeout: 10000 })
  await page.evaluate(() => document.fonts.ready.then(() => true))
  const session = await page.context().newCDPSession(page)
  await session.send('Performance.enable')
  const metrics = async () =>
    Object.fromEntries(
      (await session.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]),
    )
  // Optional one-action diagnostic pass. Keep the sampling profiler out of timed comparisons.
  const profiling = process.argv.includes('--profile')
  const rounds = profiling ? 1 : 11
  const hotspots = {}
  async function stopProfile(kind) {
    const { profile } = await session.send('Profiler.stop')
    const frames = profile.nodes.map((n) => {
      const { functionName, url, lineNumber, columnNumber } = n.callFrame
      return {
        name: functionName,
        file: url.split('/').at(-1),
        line: lineNumber + 1,
        column: columnNumber + 1,
        hits: n.hitCount,
      }
    })
    hotspots[kind] = {
      total: profile.samples.length,
      top: frames.sort((a, b) => b.hits - a.hits).slice(0, 15),
    }
  }
  if (profiling) await session.send('Profiler.enable')
  const samples = { typing: [], switching: [], live: [] }
  async function run(kind, action, expected, event) {
    await page.evaluate((type) => {
      window.start = undefined
      if (type)
        window.addEventListener(
          type,
          () => {
            window.start = performance.now()
          },
          { capture: true, once: true },
        )
    }, event)
    if (profiling) await session.send('Profiler.start')
    const before = await metrics()
    await action()
    const ms = await page.evaluate(async ({ id, text }) => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
      if (!window.start) throw Error('Missing action')
      while (
        id
          ? !document.querySelector('[data-message-id="' + id + '"]')
          : document.querySelector('[aria-label="Team message"]').textContent !== text
      ) {
        if (performance.now() - window.start > 15000) throw Error('Missing result ' + (id ?? text))
        await frame()
      }
      // Two frames after DOM confirmation provide a paint opportunity.
      await frame()
      await frame()
      return performance.now() - window.start
    }, expected)
    const after = await metrics()
    if (profiling) await stopProfile(kind)
    samples[kind].push({
      ms,
      ...Object.fromEntries(
        ['ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration'].map((k) => [
          k,
          (after[k] - before[k]) * 1000,
        ]),
      ),
    })
    console.error(kind, ms)
  }
  await input.click()
  for (let i = 0; i < rounds; i++)
    await run('typing', () => page.keyboard.press('x'), { text: 'x'.repeat(i + 1) }, 'keydown')
  const button = (name) =>
    page.locator('.team-channels').getByRole('button', { name: new RegExp('^' + name, 'i') })
  for (let i = 0; i < rounds; i++)
    await run(
      'switching',
      () => button(i % 2 ? 'general' : 'engineering').click(),
      { id: i % 2 ? 'work-benchmark-99' : 'post-5999' },
      'click',
    )
  await button('general').click()
  await page.locator('[data-message-id="work-benchmark-99"]').waitFor()
  for (let i = 100; i < 100 + rounds; i++) {
    await page.waitForFunction(() => !!window.release)
    await run('live', () => page.evaluate((row) => window.release(row), update(i)), {
      id: 'work-benchmark-' + i,
    })
  }
  assert.deepEqual(errors, [])
  const summary = {}
  if (!profiling)
    for (const [name, [warmup, ...rows]] of Object.entries(samples)) {
      const sorted = rows.map((r) => r.ms).sort((a, b) => a - b)
      summary[name] = { median: (sorted[4] + sorted[5]) / 2, p95: sorted[9] }
    }
  console.log(
    JSON.stringify(
      {
        seed,
        fixture: {
          channels: channels.length,
          posts: team.length,
          agents: library.length,
          issues: issues.length,
          initialFindings: ticket.worklog.length,
        },
        viewport,
        node: process.version,
        os: [os.platform(), os.release(), os.arch(), os.cpus()[0].model],
        chromium: browser.version(),
        summary,
        samples,
        hotspots,
      },
      null,
      2,
    ),
  )
  if (process.argv.includes('--journey')) {
    if (!process.argv.includes('--large')) throw Error('The journey requires the large fixture')
    await checkDraftJourney(page, update, 200, 320)
    await checkDraftJourney(page, update, 201, 1440)
    assert.deepEqual(errors, [])
    console.error('Draft, focus and ordered live search passed at 320 and 1440px')
  }
} finally {
  await browser.close()
}
