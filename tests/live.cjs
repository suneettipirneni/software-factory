// Manual smoke test. Uses the signed-in Codex account and a fresh SQLite database.
const { _electron } = require('@playwright/test')
const { mkdtempSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const assert = require('node:assert/strict')
;(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-native-'))
  console.log('Evidence directory', dir)
  const b = await _electron.launch({
    executablePath: process.argv[2],
    args: [],
    env: { ...process.env, FACTORY_WORKSPACE: process.cwd(), FACTORY_DB: join(dir, 'live.sqlite') },
    timeout: 20000,
  })
  try {
    const p = await b.firstWindow()
    assert.equal(await p.evaluate(() => typeof window.require), 'undefined')
    p.on('pageerror', (e) => console.log(e.message.slice(0, 180)))
    const start = Date.now()
    const log = (...s) => console.log(Date.now() - start, ...s)
    await p.waitForSelector('.floor.ready')
    await p.waitForTimeout(800)
    await p.screenshot({ path: join(dir, 'home.png') })
    await p.evaluate(() => {
      const el = document.querySelector('.desk')
      const timeline = []
      window.timeline = timeline
      let prev = ''
      const observer = new MutationObserver(() => {
        const node = el.querySelector('.log')
        if (!node) return
        const entry = {
          time: Math.round(performance.now()),
          assistant: [...node.querySelectorAll('.prose-text')].map((x) => x.textContent.length),
          length: node.textContent.length,
          anim: node.querySelectorAll('[data-sd-animate]').length,
          worker: el.querySelector('canvas')?.dataset.worker,
          stage: el.querySelector('.inspector .status')?.textContent,
        }
        const key = JSON.stringify({ ...entry, time: 0 })
        if (key !== prev) timeline.push(entry)
        prev = key
      })
      observer.observe(el, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-worker'],
      })
    })

    await p.getByLabel('New session', { exact: true }).first().click()
    await p.getByRole('tab', { name: 'Codex', exact: true }).click()
    await p.getByLabel('Session title').fill('Verify transcript parsing')
    await p
      .getByLabel('Instructions', { exact: true })
      .fill(
        'Read-only validation. First send one short progress message, then run pwd and then pnpm test as separate commands. No changes or other commands. Summarize the transcript tests and totals in Markdown in 70 words, with a short list. Do not use other agents.',
      )
    await p.getByText('Run with Codex', { exact: true }).click()
    await p.waitForSelector('.log')
    let prev = '',
      captured = new Set()
    for (let i = 0; i < 250; i++) {
      const result = await p.evaluate(() => ({
        stage: document.querySelector('.inspector .status')?.innerText,
        active: document.querySelector('.floor')?.getAttribute('data-active'),
        words: document.querySelectorAll('[data-sd-animate]').length,
        len: document.querySelector('.log')?.innerText.length,
        working: !![...document.querySelectorAll('button')].find(
          (x) => x.innerText.trim() === 'Stop',
        ),
      }))
      if (JSON.stringify(result) !== prev) {
        prev = JSON.stringify(result)
        log(prev)
      }
      if (!captured.has(result.stage)) {
        captured.add(result.stage)
        await p.screenshot({ path: join(dir, result.stage + '.png') })
      }
      if (!result.working && i > 3) break
      await p.waitForTimeout(180)
    }
    await p.waitForTimeout(900)
    const data = await p.evaluate(() => window.timeline)
    writeFileSync(join(dir, 'timeline.json'), JSON.stringify(data))
    log((await p.locator('.log').innerText()).slice(-800))
    await p.screenshot({ path: join(dir, 'done.png') })
    await p.getByRole('tab', { name: 'Review', exact: true }).click()
    await p.waitForTimeout(500)
    await p.screenshot({ path: join(dir, 'review.png') })
    const lengths = new Set(data.map((x) => x.assistant.join('-')))
    const positions = new Set(data.map((x) => x.worker).filter(Boolean))
    console.log('Distinct reply lengths', lengths.size, 'Worker states', positions.size, 'Stages', [
      ...captured,
    ])
    assert.ok(lengths.size > 2)
    assert.ok(positions.size > 2)
    assert.ok(data.some((x) => x.anim > 0))
    assert.ok(data.some((x) => x.stage === 'Testing'))
    assert.ok(data.at(-1).stage === 'In review')
  } finally {
    await b.close()
  }
})()
