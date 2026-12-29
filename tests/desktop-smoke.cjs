// Run directly against an unpacked app. No development server or signed-in account.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { once, EventEmitter } = require('node:events')
const {
  accessSync,
  constants,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
} = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { _electron } = require('@playwright/test')

const label = 'fixture/desktop-smoke'

function verifyState(db) {
  const row = db.prepare("SELECT body FROM state WHERE name = 'projects'").get()
  assert.ok(row, 'Project did not reach SQLite')
  assert.deepEqual(JSON.parse(row.body), [label])
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM jobs').get().count, 0, 'Unexpected job')
}

async function ready(page) {
  await page.getByTitle('Repository', { exact: true }).waitFor()
  assert.match(page.url(), /^http:\/\/127\.0\.0\.1:\d+\/#root=[a-f0-9]{24}$/)
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  assert.equal(await page.evaluate(() => typeof window.__factoryFlushWrites), 'function')
}

// Opt in so the normal smoke test still exercises immediate input during startup.
// Buffered task entries cover renderer startup before the first usable controls.
async function profileFloor(page) {
  const stop = await require('./workflow-metrics.ts').measureFrames(page)
  const startup = await page.evaluate(async () => {
    const tasks = []
    const supported = PerformanceObserver.supportedEntryTypes.includes('longtask')
    const observer = new PerformanceObserver((list) => tasks.push(...list.getEntries()))
    if (supported) observer.observe({ type: 'longtask', buffered: true })
    const controlsObserved = performance.now()
    const floor = await new Promise((resolve) => {
      const deadline = setTimeout(() => finish('timeout'), 15000)
      const changes = new MutationObserver(check)
      function finish(phase) {
        changes.disconnect()
        clearTimeout(deadline)
        resolve({ phase, observed: Math.round(performance.now()) })
      }
      function check() {
        if (document.querySelector('.floor.ready')) finish('rendered')
        else if (document.querySelector('.floor .no-gl')) finish('fallback')
      }
      changes.observe(document.body, {
        attributes: true,
        childList: true,
        subtree: true,
        attributeFilter: ['class'],
      })
      check()
    })
    await new Promise((resolve) => setTimeout(resolve, 250))
    tasks.push(...observer.takeRecords())
    observer.disconnect()
    return {
      controlsObserved: Math.round(controlsObserved),
      floor,
      firstContentfulPaint:
        Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime) || null,
      longTasks: supported
        ? tasks.map(({ startTime, duration }) => [Math.round(startTime), Math.round(duration)])
        : null,
    }
  })
  console.log('Renderer startup (ms)', JSON.stringify({ ...startup, frames: await stop() }))
  assert.equal(startup.floor.phase, 'rendered', 'Expected a complete first WebGL draw')
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'first-draw.png') })
}

function initRepository(workspace) {
  execFileSync('git', ['init', '-q', '-b', 'main', workspace], {
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  })
}

async function checkCheckoutPin(page, workspace) {
  const read = () =>
    page.evaluate(async () => {
      const response = await fetch('/api/state', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Factory': '1',
          'X-Factory-Root': new URLSearchParams(location.hash.slice(1)).get('root'),
        },
        body: '{}',
      })
      return { status: response.status, body: await response.json() }
    })
  const marker = join(workspace, '.git')
  const original = join(workspace, '..', 'original-git')
  assert.deepEqual((await read()).body.projects, [label])
  renameSync(marker, original)
  initRepository(workspace)
  const blocked = await read()
  assert.equal(blocked.status, 400)
  assert.match(blocked.body.error, /checkout is unavailable/)
  assert.equal(blocked.body.projects, undefined)
  renameSync(marker, join(workspace, '..', 'replacement-git'))
  renameSync(original, marker)
  assert.deepEqual((await read()).body.projects, [label])
  console.log('The open window rejected a replacement repository and recovered the original.')
}

async function checkTitlebar(page) {
  if (process.platform !== 'darwin') {
    assert.equal(await page.locator('html').getAttribute('data-titlebar'), null)
    return
  }
  const toggle = page.getByTitle('Toggle navigation labels', { exact: true })
  const expanded = await toggle.getAttribute('aria-expanded')
  for (const state of [expanded, expanded === 'true' ? 'false' : 'true']) {
    await page.waitForFunction((state) => {
      const logo = document.querySelector('.logo')
      const rail = logo.closest('.rail')
      return (
        logo.getAttribute('aria-expanded') === state &&
        (state === 'true' ? rail.clientWidth >= 164 : rail.clientWidth <= 48)
      )
    }, state)
    const issues = await page.evaluate(() => {
      const { x } = navigator.windowControlsOverlay.getTitlebarAreaRect()
      const bar = document.querySelector('.topbar')
      const failures = []
      if (x <= 0 || getComputedStyle(bar).webkitAppRegion !== 'drag') failures.push('drag area')
      for (const button of document.querySelectorAll('.logo, .topbar button')) {
        const rect = button.getBoundingClientRect()
        if (!rect.width) continue
        const center = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        if (
          (rect.left < x && rect.top < bar.offsetHeight) ||
          rect.right > innerWidth ||
          !button.contains(center) ||
          (bar.contains(button) && getComputedStyle(button).webkitAppRegion !== 'no-drag')
        ) {
          failures.push(button.title || button.ariaLabel || button.textContent)
        }
      }
      return failures
    })
    assert.deepEqual(issues, [])
    await toggle.press('Enter')
  }
}

async function followedThread(page, create) {
  await ready(page)
  await page.getByTitle('Repository', { exact: true }).click()
  await page.getByRole('menuitem', { name: label, exact: true }).click()
  await page.getByTitle('Team', { exact: true }).click()
  if (create) {
    await page.getByLabel('Team message').fill('Check the discount boundary')
    await page.getByRole('button', { name: 'Post', exact: true }).click()
    await page.getByTitle('Follow thread', { exact: true }).click()
  }
  const post = page.locator('.team-message').filter({ hasText: 'Check the discount boundary' })
  await post.getByTitle('Unfollow thread', { exact: true }).waitFor()
  await page.evaluate(async () => window.__factoryFlushWrites())
  if (!create && process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'team-relaunch.png') })
  await page.getByTitle('Repository', { exact: true }).click()
  await page.getByRole('menuitem', { name: 'All projects', exact: true }).click()
  await page.getByTitle('Goals', { exact: true }).click()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const title = page.getByLabel('Goal title')
  if (create) {
    await button('New goal').click()
    await title.fill('Discount boundary')
    await button('Save draft').click()
    await title.waitFor({ state: 'detached' })
  } else {
    await button('Goal drafts').click()
    await button('Edit Discount boundary').click()
    assert.equal(await title.inputValue(), 'Discount boundary')
    assert.equal(await page.getByLabel('Success criteria').inputValue(), '')
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'desktop-draft.png') })
    await page.keyboard.press('Escape')
  }
}

async function exercise(app, profile, workspace) {
  const page = await app.firstWindow({ timeout: 30000 })
  const host = await app.evaluate(({ app }) => ({
    packaged: app.isPackaged,
    profile: app.getPath('userData'),
  }))
  assert.equal(host.packaged, true, 'Expected an unpacked production app')
  assert.equal(realpathSync(host.profile), profile, 'Unexpected Electron profile')
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(20000)
  await ready(page)
  if (process.env.FACTORY_PROFILE_FLOOR === '1') await profileFloor(page)
  const stop = await require('./workflow-metrics.ts').measureFrames(page)
  const original = page.url()
  const projects = page.getByTitle('Repository', { exact: true })
  await projects.click()
  await page.getByRole('menuitem', { name: 'Add project', exact: true }).click()
  await page.getByLabel('Project name', { exact: true }).fill(label)
  await page.getByRole('button', { name: 'Open project', exact: true }).click()
  await page.evaluate(async () => {
    await window.__factoryFlushWrites()
    // A remembered selection alone must not satisfy the persistence check.
    sessionStorage.clear()
  })

  // Report timing separately from correctness. CI graphics backends vary.
  console.log('Project creation frame intervals (ms)', await stop())
  await page.reload({ waitUntil: 'domcontentloaded' })
  await ready(page)
  await checkTitlebar(page)
  assert.equal(page.url(), original, 'Workspace changed during reload')
  await projects.click()
  await page.getByRole('menuitem', { name: label, exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByTitle('Workspace details', { exact: true }).first().click()
  const storagePanel = page.getByRole('region', { name: 'Workspace storage' })
  await storagePanel.getByText('Journal', { exact: true }).waitFor()
  assert.match(await storagePanel.innerText(), /free of/)
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'desktop-storage.png') })
  await page.getByRole('button', { name: 'Create backup', exact: true }).click()
  await page.getByText(/Backup verified/).waitFor()
  const backupPath = await page.locator('.backup-path code').textContent()
  await page.getByRole('button', { name: 'Create recovery copy', exact: true }).click()
  await page.getByText(/Recovery copy verified/).waitFor()
  const copyPath = await page.locator('.backup-path code').textContent()
  assert.notEqual(backupPath, copyPath)
  for (const file of [backupPath, copyPath]) {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      verifyState(db)
    } finally {
      db.close()
    }
  }
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'desktop-recovery.png') })
  await page.keyboard.press('Escape')
  console.log('Desktop backup and separate recovery copy both contain the saved project.')
  await checkCheckoutPin(page, workspace)
  await followedThread(page, true)
  assert.deepEqual(errors, [])
}

// The process must stay alive until quit is requested. A late exit after the
// deadline cannot turn a failed shutdown into a successful run.
async function supervise(child, exercise, quit, timeout = 90000) {
  const exited = once(child, 'exit')
  let phase = 'running'
  const completed = exited.then(([code, signal]) => {
    assert.equal(phase, 'quitting', 'App exited before quit')
    assert.equal(signal, null, 'App terminated by ' + signal)
    assert.equal(code, 0, 'App failed to exit cleanly')
    phase = 'closed'
  })
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error('Desktop timeout while ' + phase)), timeout)
  })
  try {
    await Promise.race([exercise(), completed, deadline])
    assert.equal(phase, 'running')
    phase = 'quitting'
    await Promise.race([Promise.all([quit(), completed]), deadline])
  } finally {
    clearTimeout(timer)
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
      await exited
    }
  }
}

async function smoke(executablePath) {
  accessSync(executablePath, constants.X_OK)
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-desktop-smoke-')))
  const database = join(root, 'state.sqlite')
  const workspace = join(root, 'workspace')
  const profile = join(root, 'profile')
  try {
    mkdirSync(workspace)
    initRepository(workspace)
    const launch = () =>
      _electron.launch({
        executablePath,
        cwd: workspace,
        args: ['--user-data-dir=' + profile, '--noerrdialogs'],
        env: {
          PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
          HOME: root,
          TMPDIR: root + '/',
          CODEX_HOME: join(root, 'codex'),
          FACTORY_WORKSPACE: workspace,
          FACTORY_DB: database,
        },
        timeout: 30000,
      })
    const app = await launch()
    await supervise(
      app.process(),
      () => exercise(app, profile, workspace),
      () => app.close(),
    )
    const reopened = await launch()
    await supervise(
      reopened.process(),
      async () => followedThread(await reopened.firstWindow(), false),
      () => reopened.close(),
    )
    console.log('Team follow restored after quitting and relaunching the application.')
    console.log('An incomplete goal draft reopened without running Codex.')
    const db = new DatabaseSync(database, { readOnly: true })
    try {
      verifyState(db)
      assert.equal(
        db.prepare('SELECT count(*) AS n FROM goal_drafts WHERE input IS NOT NULL').get().n,
        1,
      )
      assert.equal(db.prepare('SELECT count(*) AS n FROM goals').get().n, 0)
      const follows = db.prepare("SELECT body FROM state WHERE name = 'teamFollows'").get()
      assert.equal(JSON.parse(follows.body).length, 1)
      const owner = db.prepare('SELECT directory, repository FROM checkout_binding').get()
      assert.match(owner.directory, /^[a-f0-9]{64}$/)
      assert.match(owner.repository, /^[a-f0-9]{64}$/)
    } finally {
      db.close()
    }
    console.log(
      'Packaged Factory opened, persisted a project across reload and quit with zero jobs.',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// Validate failure handling without an Electron runtime or paid turns.
if (process.argv[2] === '--check') {
  const test = require('node:test')
  function processStub() {
    const child = new EventEmitter()
    child.exitCode = child.signalCode = null
    child.finish = (code, signal = null) => {
      child.exitCode = code
      child.signalCode = signal
      child.emit('exit', code, signal)
    }
    child.kill = (signal) => child.finish(null, signal)
    return child
  }
  const pending = () => new Promise(() => {})
  test('only a clean exit after quit succeeds', async () => {
    const child = processStub()
    await supervise(
      child,
      async () => {},
      () => child.finish(0),
    )
    const early = processStub()
    await assert.rejects(
      supervise(
        early,
        () => {
          early.finish(0)
          return pending()
        },
        assert.fail,
      ),
      /before quit/,
    )
    const crash = processStub()
    await assert.rejects(
      supervise(
        crash,
        async () => {},
        () => crash.finish(1),
      ),
      /cleanly/,
    )
  })
  test('timeout during startup or shutdown terminates the process and rejects late success', async () => {
    for (const phase of ['running', 'quitting']) {
      const child = processStub()
      let complete
      const delayed = () =>
        new Promise((resolve) => {
          complete = resolve
        })
      const quit = phase === 'running' ? assert.fail : delayed
      await assert.rejects(
        supervise(child, phase === 'running' ? delayed : async () => {}, quit, 10),
        new RegExp('timeout while ' + phase),
      )
      complete()
      assert.equal(child.signalCode, 'SIGKILL')
    }
  })
  test('require persisted project data and reject recorded agent jobs', () => {
    const db = new DatabaseSync(':memory:')
    try {
      db.exec('CREATE TABLE state(name TEXT, body TEXT); CREATE TABLE jobs(id TEXT)')
      assert.throws(() => verifyState(db), /SQLite/)
      db.prepare("INSERT INTO state VALUES ('projects', ?)").run(JSON.stringify([label]))
      verifyState(db)
      db.exec("INSERT INTO jobs VALUES ('unexpected')")
      assert.throws(() => verifyState(db), /Unexpected job/)
    } finally {
      db.close()
    }
  })
} else {
  smoke(resolve(process.argv[2] || 'release/mac-arm64/Factory.app/Contents/MacOS/Factory')).catch(
    (error) => {
      console.error(error)
      process.exitCode = 1
    },
  )
}
