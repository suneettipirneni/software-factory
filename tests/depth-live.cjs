// Opt-in real Codex audit. Only the disposable checkout is writable by Builder.
const { chromium } = require('@playwright/test')
const { startFactory } = require('../server/service.ts')
const { DatabaseSync } = require('node:sqlite')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
async function main() {
  assert.ok(process.argv.includes('--signed-in'), 'Pass --signed-in to run real Codex jobs')
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'factory-depth-')))
  const out = fs.mkdtempSync(join(process.env.FACTORY_EVIDENCE || tmpdir(), 'depth-'))
  process.env.FACTORY_DB = join(out, 'journal.sqlite')
  process.env.FACTORY_PROJECTS = ''
  const log = (line) => {
    console.log(line)
    fs.appendFileSync(join(out, 'JOURNAL.md'), line + '\n\n')
  }
  log('Evidence ' + out + ' checkout ' + root)
  const spec = `import test from 'node:test'
import assert from 'node:assert/strict'
import {reserve} from './inventory.mjs'
test('two units fit',()=>assert.deepEqual(reserve({a:3},[{sku:'a',qty:2}]),{a:1}))
test('duplicate lines cannot oversell',()=>assert.throws(()=>reserve({a:3},[{sku:'a',qty:2},{sku:'a',qty:2}]),RangeError))
`
  fs.writeFileSync(join(root, 'inventory.test.mjs'), spec)
  fs.writeFileSync(
    join(root, 'inventory.mjs'),
    `export function reserve(stock, lines) {
  for (const {sku,qty} of lines) {
    if(stock[sku] < qty) throw new RangeError('Unfulfillable')
    stock[sku] -= qty
  }
  return stock
}
`,
  )
  const run = (args) =>
    spawnSync(process.execPath, args, {
      cwd: root,
      encoding: 'utf8',
      timeout: 15000,
      env: { PATH: process.env.PATH },
    })
  const probe = `import assert from 'node:assert/strict'; import {reserve} from './inventory.mjs';
  const s={a:4,b:2}; const original={...s};
  assert.throws(()=>reserve(s,[{sku:'a',qty:1},{sku:'b',qty:3}]),RangeError);assert.deepEqual(s,original);
  for(const qty of [0,-1,1.5,NaN,Infinity,'1',Number.MAX_SAFE_INTEGER+1])assert.throws(()=>reserve({...original},[{sku:'a',qty}]),RangeError);
  for(const sku of ['missing','constructor','toString','__proto__'])assert.throws(()=>reserve({},[{sku,qty:1}]),RangeError);
  const hidden=Object.defineProperty({},'part',{value:3});
  assert.equal(reserve(hidden,[]).part,3);
  assert.equal(reserve(hidden,[{sku:'part',qty:2}]).part,1); assert.equal(hidden.part,3);
  const result=reserve(Object.freeze(s),[{sku:'b',qty:1},{sku:'b',qty:1}]);assert.deepEqual(result,{a:4,b:0});assert.notEqual(reserve(s,[]),s)`
  assert.notEqual(run(['--input-type=module', '-e', probe]).status, 0)
  const server = await startFactory(root, 0, resolve('dist'), 'codex')
  let browser, db
  try {
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    })
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    await page.goto(server.url)
    await page.getByTitle('Goals', { exact: true }).click()
    await click('New goal')
    await page.getByLabel('Goal title').fill('Prevent partial stock reservations')
    await page
      .getByLabel('Desired result')
      .fill(
        'Fix inventory.mjs and add durable regression coverage in a new Node test file. Keep existing tests unchanged. Stay local, no external tools, installs, network or git. Use node --test. Keep reports concise.',
      )
    await page
      .getByLabel('Success criteria')
      .fill(
        'Success returns a fresh inventory with duplicate lines deducted cumulatively. Never mutate stock, even on a later failure.\nThrow RangeError for unknown or inherited SKUs, overselling, or quantities other than positive safe integers.\nAdd regression tests covering both behaviors and keep original tests passing.',
      )
    await page.getByRole('button', { name: 'Delivery options' }).click()
    assert.equal(await page.getByLabel('Team pipeline').innerText(), 'Automatic review')
    await page.getByRole('switch', { name: /Allow Builder to edit/ }).click()
    await click('Start goal')
    db = new DatabaseSync(process.env.FACTORY_DB, { readOnly: true })
    const latest = db.prepare('SELECT body FROM goals')
    await page.getByTitle('Team', { exact: true }).click()
    await page
      .locator('.team-channels')
      .getByRole('button', { name: /^#?\s*goals\b/i })
      .first()
      .click({ timeout: 3000 })
      .catch(() => {})
    const start = Date.now()
    let last = '',
      goal
    while (Date.now() - start < 720000) {
      goal = JSON.parse(latest.get()?.body || 'null')
      if (goal) {
        const key = [goal.cycle, goal.steps.length, goal.status].join('-')
        if (key !== last) {
          last = key
          log(Math.round((Date.now() - start) / 1000) + 's ' + key + ' ' + goal.note)
          await page.waitForTimeout(1100)
          await page
            .getByRole('button', { name: /\d+ repl(y|ies)/i })
            .first()
            .click({ timeout: 350 })
            .catch(() => {})
          await page.screenshot({ path: join(out, key + '.png') })
        }
        if (goal.status !== 'running') break
      }
      await page.waitForTimeout(1000)
    }
    await page.getByTitle('Goals', { exact: true }).click()
    await page.waitForTimeout(1200)
    await page.screenshot({ path: join(out, 'decision.png') })
    for (const s of goal.steps)
      log(
        [
          s.agent || s.role,
          s.outcome,
          s.commands.length + ' commands',
          s.files.length + ' files',
          (s.teamUpdates || []).length + ' updates',
        ].join(' · '),
      )
    assert.equal(goal.proofPolicy, 'independent-v1')
    assert.equal(new Set(goal.steps.map((s) => s.job)).size, goal.steps.length)
    for (const slot of [2, 3, 4, 5]) {
      const step = goal.steps.findLast((s) => s.cycle === goal.cycle && s.slot === slot)
      assert.equal(step?.verification?.state, 'checked', step?.agent)
    }
    const result = run(['--input-type=module', '-e', probe])
    const suite = run(['--test'])
    fs.writeFileSync(join(out, 'host.txt'), result.stderr + suite.stdout + suite.stderr)
    log(
      'Independent probe exit ' +
        result.status +
        ' suite exit ' +
        suite.status +
        ' approval ' +
        (await page.getByText('Automatically approved locally', { exact: true }).isVisible()),
    )
    assert.equal(result.status, 0)
    assert.equal(suite.status, 0)
    assert.equal(fs.readFileSync(join(root, 'inventory.test.mjs'), 'utf8'), spec)
    assert.equal(goal.status, 'review')
    assert.ok(
      fs
        .readdirSync(root)
        .some((path) => path !== 'inventory.test.mjs' && path.endsWith('.test.mjs')),
    )
    assert.ok(await page.getByText('Automatically approved locally', { exact: true }).isVisible())
  } finally {
    db?.close()
    await browser?.close()
    server.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
