import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openQaBrowser, type QaFrame } from '../server/production/browser.ts'
import { apiRequest, startLocalApi } from '../server/production/localApi.ts'

const html = `<button onclick="book('POST')">Book</button><output></output>
<script>
async function book(method){
 const r=await fetch('/api/book?sync=1',{method, headers:method==='POST'?{'Idempotency-Key':'one-click'}:{'X-Desk-Pending':'guest','X-Desk-Revision':'1','X-Private-Token':'ignore'}})
 document.querySelector('output').textContent='Bookings '+(await r.json()).count
}
book('GET').catch(e=>document.querySelector('output').textContent=e.message)
</script>`
const server = `import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
const db=new DatabaseSync(process.env.DB_PATH)
db.exec('create table t(x)')
createServer((req,res)=>{
 if(req.url==='/api/book?sync=1'&&req.method==='GET'&&
   (req.headers['x-desk-pending']!=='guest'||req.headers['x-desk-revision']!=='1'||req.headers['x-private-token']))return res.end('{}')
 if(req.method==='POST'&&req.headers['idempotency-key']==='one-click')db.exec('insert into t values(1)')
 res.end(req.url==='/'?readFileSync('public/index.html'):JSON.stringify(db.prepare('select count(*) as count from t').get()))
}).listen(process.env.SOCKET_PATH)`

test('preview accepts only bounded app sync headers', () => {
  const valid = (sync: Record<string, string>) =>
    apiRequest.safeParse({ method: 'GET', path: '/api/state', sync }).success
  assert.equal(valid({ 'x-desk-revision': '12', 'x-desk-pending': 'a,b' }), true)
  for (const name of [
    'host',
    'cookie',
    'authorization',
    'x-forwarded-host',
    'x-desk-token',
    'connection',
    'content-length',
  ])
    assert.equal(valid({ [name]: 'bad' }), false)
  assert.equal(valid({ 'x-app-watch': '1\r\nHost: other' }), false)
  assert.equal(valid({ 'x-app-pending': 'x'.repeat(1025) }), false)
  assert.equal(
    valid(Object.fromEntries(Array.from({ length: 7 }, (_, i) => ['x-a' + i + '-cursor', '1']))),
    false,
  )
})

test('reviewing an app cannot enable server execution without operator opt-in', async (t) => {
  const previous = process.env.FACTORY_NODE_SQLITE_QA
  delete process.env.FACTORY_NODE_SQLITE_QA
  t.after(() => {
    if (previous !== undefined) process.env.FACTORY_NODE_SQLITE_QA = previous
  })
  await assert.rejects(startLocalApi(server, html, new AbortController().signal), /unavailable/)
})

test(
  'isolated backend reviews require the exact document, SQLite and fresh data per reviewer',
  { skip: process.platform !== 'darwin' || Number(process.versions.node.split('.')[0]) < 24 },
  async (t) => {
    const previous = process.env.FACTORY_NODE_SQLITE_QA
    process.env.FACTORY_NODE_SQLITE_QA = '1'
    t.after(() => {
      if (previous === undefined) delete process.env.FACTORY_NODE_SQLITE_QA
      else process.env.FACTORY_NODE_SQLITE_QA = previous
    })
    const signal = new AbortController().signal
    await assert.rejects(
      startLocalApi(server.replace("readFileSync('public/index.html')", "'wrong'"), html, signal),
      /Unexpected app document/,
    )
    await assert.rejects(
      startLocalApi(server.replace('process.env.DB_PATH', "':memory:'"), html, signal),
    )
    for (const narrow of [false, true]) {
      const controller = new AbortController()
      const frames: QaFrame[] = []
      const browser = await openQaBrowser(
        html,
        controller.signal,
        (frame) => frames.push(frame),
        narrow,
        server,
      )
      try {
        const read = async () =>
          (await browser.call({ action: 'read' })).map((p) => p.text ?? '').join('')
        // A read can race the app's asynchronous response under load.
        // Wait for the UI without ever repeating the mutating gesture.
        async function expectCount(expected: RegExp) {
          const end = Date.now() + 4000
          let text = await read()
          while (!expected.test(text) && Date.now() < end) {
            await new Promise((resolve) => setTimeout(resolve, 60))
            text = await read()
          }
          assert.match(text, expected, JSON.stringify({ text, api: frames.at(-1)?.api }))
        }
        await expectCount(/Bookings 0/)
        assert.deepEqual(frames.at(-1)?.api, { reads: 1, writes: 0 })
        await browser.call({ action: 'click', x: 20, y: 17 })
        await expectCount(/Bookings 1/)
        assert.deepEqual(frames.at(-1)?.api, { reads: 1, writes: 1 })
        await assert.rejects(browser.call({ action: 'read', text: 'desk 3' }), /unavailable/)
        await browser.call({ action: 'read', text: 'desk 2' })
        await expectCount(/Desk 2[\s\S]*Bookings 1/)
        await browser.call({ action: 'click', x: 20, y: 17 })
        await expectCount(/Bookings 2/)
        await browser.call({ action: 'read', text: 'desk 1' })
        // This fixture deliberately doesn't poll. A remount would read 2.
        await expectCount(/Desk 1[\s\S]*Bookings 1/)
        assert.equal(frames.at(-1)?.actionCount, 2)
        assert.deepEqual(frames.at(-1)?.api, { reads: 2, writes: 2 })
        controller.abort()
        await assert.rejects(read(), /closed/)
      } finally {
        browser.release()
      }
    }
  },
)

test(
  'interactive sign-off reads committed blobs only and revokes an older database on restart and change',
  { skip: process.platform !== 'darwin' || Number(process.versions.node.split('.')[0]) < 24 },
  async (t) => {
    const { appPreview } = await import('../server/production/appPreview.ts')
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const { execFileSync } = await import('node:child_process')
    const cwd = mkdtempSync(join(tmpdir(), 'try-app-'))
    const prior = process.env.FACTORY_NODE_SQLITE_QA
    process.env.FACTORY_NODE_SQLITE_QA = '1'
    t.after(() => {
      rmSync(cwd, { recursive: true, force: true })
      if (prior === undefined) delete process.env.FACTORY_NODE_SQLITE_QA
      else process.env.FACTORY_NODE_SQLITE_QA = prior
    })
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-c',
          'core.hooksPath=/dev/null',
          '-c',
          'user.email=tests@localhost',
          '-c',
          'user.name=QA',
          ...args,
        ],
        { cwd, encoding: 'utf8' },
      ).trim()
    git('init', '-q')
    git('commit', '--allow-empty', '-qm', 'base')
    const base = git('rev-parse', 'HEAD')
    mkdirSync(join(cwd, 'public'))
    writeFileSync(join(cwd, 'server.mjs'), server)
    writeFileSync(join(cwd, 'public/index.html'), html)
    git('add', '.')
    git('commit', '-qm', 'app')
    const commit = git('rev-parse', 'HEAD')
    writeFileSync(join(cwd, 'server.mjs'), 'throw Error()')
    writeFileSync(join(cwd, 'public/index.html'), 'different')
    const review = {
      candidate: 0,
      summary: 'Checked a booking',
      verdict: 'passed',
      actions: 3,
      run: 'phone',
      api: { reads: 1, writes: 2 },
    }
    const ticket = {
      id: 'work',
      base,
      phase: 'landed',
      handover: { commit },
      localApiRequired: true,
      acceptance: { candidate: 0, ready: true },
      productReview: { ...review, mode: 'narrow', desktop: { ...review, run: 'desktop' } },
      qaBrowser: { ...review, live: false, narrow: true },
    }
    const state = {
      tickets: [ticket],
    } as unknown as import('../shared/production/contracts.ts').ProductionState
    const preview = appPreview(
      cwd,
      () => state,
      () => {},
    )
    t.after(() => preview.close())
    const target = { session: crypto.randomUUID(), ticket: 'work', commit }
    const call = (method = 'GET', path = '/api/book') =>
      preview.handle({ ...target, type: 'fetch', request: { method, path, key: 'one-click' } })
    await assert.rejects(
      preview.handle({ ...target, type: 'open', commit: base }),
      /unavailable|no longer/,
    )
    assert.deepEqual(await preview.handle({ ...target, type: 'open' }), { html })
    await assert.rejects(call('GET', '/api/../outside'))
    await assert.rejects(call('GET', 'https://example.invalid/api/'))
    assert.deepEqual(await call('POST'), { status: 200, body: '{"count":1}' })
    const stale = { ...target }
    target.session = crypto.randomUUID()
    await preview.handle({ ...target, type: 'open' })
    await preview.handle({ ...stale, type: 'close' })
    assert.deepEqual(await call(), { status: 200, body: '{"count":0}' })
    ticket.handover.commit = base
    await assert.rejects(call(), /no longer/)
    ticket.handover.commit = commit
    await assert.rejects(call(), /expired/)
  },
)

test(
  'a saved change must survive a second process using the same SQLite store',
  {
    skip: process.platform !== 'darwin' || Number(process.versions.node.split('.')[0]) < 24,
  },
  async (t) => {
    const previous = process.env.FACTORY_NODE_SQLITE_QA
    process.env.FACTORY_NODE_SQLITE_QA = '1'
    t.after(() => {
      if (previous === undefined) delete process.env.FACTORY_NODE_SQLITE_QA
      else process.env.FACTORY_NODE_SQLITE_QA = previous
    })
    for (const restore of [true, false]) {
      const source = server.replace(
        'create table t(x)',
        'create table if not exists t(x)' + (restore ? '' : ';delete from t'),
      )
      const api = await startLocalApi(source, html, new AbortController().signal)
      try {
        const get = { method: 'GET', path: '/api/book' }
        assert.equal(await api.verifyRestart(), false)
        await api.invoke(get)
        await api.invoke({ method: 'POST', path: '/api/book', key: 'one-click' })
        const result = api.verifyRestart()
        await assert.rejects(api.invoke(get), /unavailable/)
        assert.equal(await result, restore)
        assert.deepEqual(api.counts, {
          reads: 1,
          writes: 1,
          ...(restore ? { restarted: true } : {}),
        })
        assert.equal(await api.verifyRestart(), false)
        await assert.rejects(api.invoke(get), /unavailable/)
      } finally {
        api.stop()
      }
    }
  },
)
