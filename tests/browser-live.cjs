// Opt-in. Uses one signed-in read-only Codex turn, an isolated database and a loopback test page.
const { createServer } = require('node:http')
const { once } = require('node:events')
const { join } = require('node:path')
const { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { chromium, _electron, expect } = require('@playwright/test')
const assert = require('node:assert/strict')
;(async () => {
  const evidence = process.env.FACTORY_EVIDENCE || tmpdir()
  mkdirSync(evidence, { recursive: true })
  const dir = mkdtempSync(join(evidence, 'factory-preview-'))
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-browser-live-')))
  const workspace = join(root, 'workspace')
  mkdirSync(workspace)
  writeFileSync(join(workspace, 'README.md'), '# Local browser fixture\n')
  console.log('Evidence', dir)
  const site = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end(
      "<title>Checkout preview</title><style>body{background:#14141b;color:white;font:22px system-ui;padding:84px}button{border:none;border-radius:18px;padding:25px 52px;background:#cabffe;font:500 24px system-ui}</style><h1>Cart</h1><script>let clicks=0</script><button onclick=\"this.textContent='Added to cart';document.title='Cart additions '+(++clicks)\">Add item</button>",
    )
  })
  site.listen(0, '127.0.0.1')
  await once(site, 'listening')
  let close = async () => {},
    app
  try {
    let p
    if (process.argv[2]) {
      app = await _electron.launch({
        executablePath: process.argv[2],
        cwd: workspace,
        args: ['--user-data-dir=' + join(root, 'profile'), '--noerrdialogs'],
        env: {
          ...process.env,
          FACTORY_PROJECTS: '',
          FACTORY_WORKSPACE: workspace,
          FACTORY_DB: join(root, 'test.sqlite'),
        },
      })
      p = await app.firstWindow()
    } else {
      process.env.FACTORY_DB = ':memory:'
      process.env.FACTORY_PROJECTS = ''
      const { startFactory } = await import('../server/service.ts')
      const factory = await startFactory(workspace, 0, join(process.cwd(), 'dist'))
      close = async () => factory.close()
      app = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
      p = await app.newPage({ viewport: { width: 1550, height: 960 }, reducedMotion: 'reduce' })
      await p.goto(factory.url)
    }
    p.setDefaultTimeout(18000)
    p.on('pageerror', (e) => console.log('error', e.message.slice(0, 200)))
    await p.getByTitle('Browser', { exact: true }).click()
    await p.getByLabel('Local address').fill('http://127.0.0.1:' + site.address().port)
    await p.getByRole('button', { name: 'Open', exact: true }).click()
    await p.waitForSelector('.preview-screen img')
    await p.screenshot({ path: join(dir, 'before.png') })
    await p.getByRole('button', { name: 'Ask Codex' }).click()
    await p
      .getByLabel('Instructions', { exact: true })
      .fill(
        'Using only the factory_browser tool, read the attached disposable local demo page, click the Add item button once and report the resulting button text. This action changes a temporary HTML label only. Do not run shell commands, use other tools or edit files.',
      )
    await p.getByText('Run with Codex', { exact: true }).click()
    await expect(p.locator('.inspector .status')).toHaveText('In review', { timeout: 120000 })
    const activity = p.getByRole('button', { name: 'Browser activity' })
    await expect(activity).toContainText('You control the preview')
    await expect(p.locator('.preview-row')).toContainText('Cart additions 1')
    await activity.click()
    const events = p.getByRole('list', { name: 'Recent browser actions' })
    await expect(events).toContainText('Codex · read')
    await expect(events.getByRole('listitem').filter({ hasText: 'Codex · click' })).toHaveCount(1)
    const transcript = await p.locator('.inspector .log').innerText()
    const actions = await events.innerText()
    console.log(transcript.slice(-540), actions)
    await p.screenshot({ path: join(dir, 'result.png') })
    assert.match(transcript, /Added to cart/i)
    writeFileSync(
      join(dir, 'JOURNAL.md'),
      [
        '# Local preview handoff',
        new Date().toISOString(),
        '[Operator opened the cart](before.png) · [Returned to operator after one click](result.png)',
        'The fixture counted one addition. The session reached In review.',
        '```text\n' + actions + '\n```',
      ].join('\n\n') + '\n',
    )
  } catch (error) {
    const page = app?.windows?.()[0] || app?.contexts?.()[0]?.pages()[0]
    await page?.screenshot({ path: join(dir, 'failure.png') }).catch(() => {})
    throw error
  } finally {
    await app?.close()
    await close()
    site.close()
    rmSync(root, { recursive: true, force: true })
  }
})()
