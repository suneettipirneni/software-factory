import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { createPreview } from '../server/browser.ts'
import { launch } from '../server/harness.ts'
test(
  'the browser hands a live page to a single turn and revokes its controls',
  { timeout: 30000 },
  async () => {
    const app = createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end('<button style="width:150px;height:120px" onclick="this.textContent=42">Add</button>')
    })
    app.listen(0, '127.0.0.1')
    await once(app, 'listening')
    const a = app.address()
    assert.ok(a && typeof a !== 'string')
    const preview = createPreview(() => [])
    try {
      const page = await preview.handle({
        action: 'open',
        mobile: false,
        url: 'http://127.0.0.1:' + a.port,
      })
      assert.ok(page?.image)
      const { url, width, height } = page
      for (const frame of [
        { url: url + 'changed', width, height },
        { url, width: 390, height },
        { url, width, height: 700 },
      ]) {
        assert.throws(() => preview.claim({ ...page, frame }, 'stale'), /preview changed/)
      }
      const owner = preview.claim({ ...page, frame: { url, width, height } }, 'turn')
      assert.throws(() => preview.claim(page, 'other'))
      await assert.rejects(owner.call({ action: 'goto', text: 'https://example.org' }))
      const job = launch(
        process.cwd(),
        { prompt: 'Check preview tool', access: 'read-only', effort: 'medium' },
        resolve('tests/fixtures/codex'),
        { browser: owner, limits: { total: 15000 } },
      )
      while (!job.done) await once(job.updates, 'update')
      assert.equal(job.outcome, 'completed')
      assert.match(job.events.join(' '), /Browser · click/)
      await preview.handle({ action: 'revoke', id: page.id })
      await assert.rejects(owner.call({ action: 'read' }))
    } finally {
      preview.close()
      app.close()
    }
  },
)

import { previewInputs } from '../src/workspace/previewInputs.ts'
import type { Operation } from '../shared/browser.ts'

test(
  'typing, Enter and scroll batches preserve order with one frame per burst',
  { timeout: 20000 },
  async () => {
    const app = createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end(
        '<input autofocus onkeydown="if(event.key===\'Enter\')document.title=this.value"><div style="height:5000px"></div>',
      )
    })
    app.listen(0, '127.0.0.1')
    await once(app, 'listening')
    const a = app.address()
    assert.ok(a && typeof a !== 'string')
    const preview = createPreview(() => [])
    try {
      const opened = await preview.handle({
        action: 'open',
        mobile: false,
        url: 'http://127.0.0.1:' + a.port,
      })
      assert.ok(opened)
      const id = opened.id
      const batches: Operation[][] = []
      const inputs = previewInputs((batch) => batches.push(batch))
      const text = 'abcdefghijklmnopqrstuvwxy'
      for (const key of text) inputs.push({ action: 'type', text: key })
      inputs.push({ action: 'press', text: 'Enter' })
      assert.deepEqual(batches, [
        [
          { action: 'type', text },
          { action: 'press', text: 'Enter' },
        ],
      ])
      const page = await preview.handle({ action: 'input', id, operations: batches[0] })
      assert.equal(page?.title, text)
      inputs.push({ action: 'scroll', text: '100' })
      inputs.push({ action: 'scroll', text: '500' })
      inputs.flush()
      assert.deepEqual(batches[1], [{ action: 'scroll', text: '600' }])
      const resized = await preview.handle({ action: 'resize', mobile: true, id })
      assert.equal(resized?.id, id)
      assert.equal(resized?.title, text)
      assert.ok(resized?.events.includes('You · press Enter'))
      assert.ok(!resized?.events.join(' ').includes(text))
      assert.equal(resized?.width, 390)
      const append = (value: string) =>
        preview.handle({
          action: 'input',
          id,
          operations: [
            { action: 'type', text: value },
            { action: 'press', text: 'Enter' },
          ],
        })
      const edits = Promise.all([append('1'), append('2'), append('3')])
      assert.throws(() => preview.claim(opened, 'early'), /pending/)
      assert.deepEqual(
        (await edits).map((p) => p?.title),
        [text + '1', text + '12', text + '123'],
      )
      const owner = preview.claim(opened, 'sample')
      await assert.rejects(preview.handle({ action: 'input', id, operations: batches[0] }))
      await assert.rejects(preview.handle({ action: 'resize', id, mobile: false }))
      owner.release()
    } finally {
      preview.close()
      app.close()
    }
  },
)

import type { TestContext } from 'node:test'
import type { RequestListener } from 'node:http'

async function site(t: TestContext, respond: RequestListener) {
  const app = createServer(respond)
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => {
    app.close()
    app.closeAllConnections()
  })
  const a = app.address()
  assert.ok(a && typeof a !== 'string')
  return 'http://127.0.0.1:' + a.port
}

test(
  'preview preserves the active page after failed loads and blocks cross-origin redirects',
  { timeout: 30000 },
  async (t) => {
    let outside = 0
    const other = await site(t, (_req, res) => {
      outside++
      res.end('different origin')
    })
    const url = await site(t, (req, res) => {
      if (req.url === '/unavailable') {
        req.socket.destroy()
        return
      }
      if (req.url === '/redirect') {
        res.writeHead(302, { location: other + '/elsewhere' })
        res.end()
        return
      }
      if (req.url === '/hop') {
        res.writeHead(302, { location: '/redirect' })
        res.end()
        return
      }
      if (req.url === '/within') {
        res.writeHead(302, { location: '/success' })
        res.end()
        return
      }
      res.setHeader('Content-Type', 'text/html')
      res.end(req.url === '/success' ? '<title>Success</title>' : '<title>Original</title>')
    })
    const preview = createPreview(() => [])
    t.after(() => preview.close())
    const initial = await preview.handle({ action: 'open', url, mobile: false })
    assert.ok(initial)
    for (const path of ['/redirect', '/hop', '/unavailable']) {
      await assert.rejects(preview.handle({ action: 'goto', id: initial.id, text: path }))
      assert.equal(outside, 0, path)
      const after = await preview.handle({ action: 'status' })
      assert.equal(after?.title, 'Original')
      assert.equal(after?.id, initial.id)
    }
    const ok = await preview.handle({ action: 'goto', id: initial.id, text: '/within' })
    assert.equal(ok?.title, 'Success')
    assert.equal(ok?.url, url + '/success')
  },
)

test(
  'revoke invalidates all queued operations even when a job ID is reused',
  { timeout: 30000 },
  async (t) => {
    const url = await site(t, (_req, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end('<title>Untouched</title><input autofocus oninput="document.title=this.value">')
    })
    const preview = createPreview(() => [])
    t.after(() => preview.close())
    const initial = await preview.handle({ action: 'open', url, mobile: false })
    assert.ok(initial)
    const old = preview.claim(initial, 'turn')
    const held = await preview.handle({ action: 'status' })
    assert.ok(held?.controlled)
    const first = old.call({ action: 'read' })
    const queued = old.call({ action: 'type', text: 'stale' })
    const settled = Promise.allSettled([first, queued])
    const revoke = { action: 'revoke', id: initial.id, controlId: held.controlId }
    const taking = preview.handle(revoke)
    assert.throws(() => preview.claim(initial, 'early'))
    await assert.rejects(preview.handle(revoke), /control has changed/)
    const revoked = await taking
    assert.equal(revoked?.controlled, false)
    assert.equal(revoked?.title, 'Untouched')
    assert.deepEqual(
      (await settled).map((x) => x.status),
      ['rejected', 'rejected'],
    )
    assert.ok(revoked)
    assert.throws(() => preview.claim(initial, 'stale'), /Preview control changed/)
    const next = preview.claim(revoked, 'turn')
    await assert.rejects(preview.handle(revoke), /control has changed/)
    await assert.rejects(old.call({ action: 'read' }))
    old.release()
    const fresh = await next.call({ action: 'type', text: 'fresh' })
    assert.ok(fresh.length > 0)
    next.release()
    assert.throws(() => preview.claim(revoked, 'stale'), /Preview control changed/)
    await assert.rejects(
      preview.handle({
        action: 'type',
        id: initial.id,
        controlId: initial.controlId,
        text: 'late',
      }),
      /control has changed/,
    )
    const after = await preview.handle({ action: 'status' })
    assert.equal(after?.title, 'fresh')
  },
)

test(
  'revocation and close discard queued keys and clicks before the next preview',
  { timeout: 30000 },
  async (t) => {
    const url = await site(t, (_req, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end(
        '<title>New</title><button autofocus style="height:180px;width:180px" onclick="document.title=\'Clicked\';localStorage.clicked=1">Click</button><script>if(localStorage.clicked)document.title="Restored"</script>',
      )
    })
    const preview = createPreview(() => [])
    t.after(() => preview.close())
    const open = () => preview.handle({ action: 'open', url, mobile: false })
    const page = await open()
    assert.ok(page)
    const id = page.id
    const owner = preview.claim(page, 'first')
    const click = { action: 'click', x: 55, y: 55 }
    const enter = { action: 'press', text: 'Enter' }
    const queued = Promise.allSettled([
      owner.call({ action: 'read' }),
      owner.call(click),
      owner.call(enter),
    ])
    const revoked = await preview.handle({ action: 'revoke', id })
    assert.equal(revoked?.title, 'New')
    assert.deepEqual(
      (await queued).map((r) => r.status),
      ['rejected', 'rejected', 'rejected'],
    )
    const input = { action: 'input', id, operations: [click, enter] }
    const pending = Promise.allSettled([preview.handle(input), preview.handle(input)])
    await preview.handle({ action: 'close', id })
    assert.deepEqual(
      (await pending).map((r) => r.status),
      ['rejected', 'rejected'],
    )
    assert.equal(await preview.handle({ action: 'status' }), null)
    const second = await open()
    assert.ok(second)
    assert.notEqual(second.id, id)
    await assert.rejects(preview.handle(input))
    await assert.rejects(owner.call(click))
    assert.equal(second.title, 'New')
    const clicked = await preview.handle({ ...input, id: second.id, operations: [click] })
    assert.equal(clicked?.title, 'Clicked')
  },
)

test('a cancelled client burst cannot flush into a different session', async () => {
  const batches: Operation[][] = []
  const inputs = previewInputs((ops) => batches.push(ops))
  inputs.push({ action: 'type', text: 'stale' })
  inputs.cancel()
  inputs.push({ action: 'type', text: 'next' })
  inputs.push({ action: 'click', x: 5, y: 5 })
  assert.deepEqual(batches, [
    [
      { action: 'type', text: 'next' },
      { action: 'click', x: 5, y: 5 },
    ],
  ])
})

test(
  'closing during a replacement load cancels the pending browser',
  { timeout: 30000 },
  async (t) => {
    let notify!: () => void
    const requested = new Promise<void>((resolve) => {
      notify = resolve
    })
    const url = await site(t, (req, res) => {
      if (req.url === '/slow') {
        notify()
        return
      }
      res.setHeader('Content-Type', 'text/html')
      res.end('<title>Original</title>')
    })
    const preview = createPreview(() => [])
    t.after(() => preview.close())
    const initial = await preview.handle({ action: 'open', url, mobile: false })
    assert.ok(initial)
    const replacement = preview.handle({ action: 'open', url: url + '/slow', mobile: false })
    const failed = assert.rejects(replacement)
    assert.throws(() => preview.claim(initial, 'early'), /pending/)
    await assert.rejects(
      preview.handle({ action: 'type', id: initial.id, text: 'late' }),
      /to open/,
    )
    await requested
    await preview.handle({ action: 'close', id: initial.id })
    await failed
    assert.equal(await preview.handle({ action: 'status' }), null)
  },
)

test(
  'a local annotation expires on input or reload and granted browser gestures report their target',
  { timeout: 30000 },
  async () => {
    const app = createServer((_, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end(
        '<title>Cart</title><button style="width:160px;height:140px" onmouseenter="document.title=\'Hover\'" ondblclick="document.title=\'Twice\'">Cart</button><div style="height:2000px"></div>',
      )
    })
    app.listen(0, '127.0.0.1')
    await once(app, 'listening')
    const a = app.address()
    assert.ok(a && typeof a !== 'string')
    const preview = createPreview(() => [])
    try {
      const url = 'http://127.0.0.1:' + a.port + '/'
      const first = await preview.handle({ action: 'open', url, mobile: false })
      assert.ok(first)
      const grant = (p: typeof first) => ({
        id: p.id,
        controlId: p.controlId,
        frame: { width: p.width, height: p.height, url, revision: p.revision },
      })
      const scrolled = await preview.handle({ action: 'scroll', text: '200', id: first.id })
      assert.ok(scrolled)
      assert.throws(() => preview.claim(grant(first), 'old'), /preview changed/)
      const next = await preview.handle({ action: 'reload', id: first.id })
      assert.ok(next)
      assert.throws(() => preview.claim(grant(scrolled), 'old'), /preview changed/)
      await preview.handle({ action: 'scroll', text: '-500', id: first.id })
      const ready = await preview.handle({ action: 'status' })
      assert.ok(ready)
      const owner = preview.claim(grant(ready), 'gestures')
      await owner.call({ action: 'hover', x: 42, y: 55 })
      const hover = await preview.handle({ action: 'status' })
      assert.equal(hover?.title, 'Hover')
      assert.equal(hover?.pointer?.action, 'hover')
      assert.equal(hover?.pointer?.x, 42)
      await owner.call({ action: 'doubleClick', x: 42, y: 55 })
      assert.equal((await preview.handle({ action: 'status' }))?.title, 'Twice')
      owner.release()
      await assert.rejects(owner.call({ action: 'click', x: 42, y: 55 }), /revoked/)
    } finally {
      preview.close()
      app.close()
    }
  },
)

test(
  'transient compositor errors retry only the frame and failed replacements keep the original page',
  { timeout: 30000 },
  async (t) => {
    const url = await site(t, (_req, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end(
        `<title>0</title><button style="width:120px;height:90px" onclick="document.title=String(Number(document.title)+1)">Add</button>`,
      )
    })
    let remaining = 1,
      captures = 0
    const preview = createPreview(
      () => [],
      async (page) => {
        captures++
        if (remaining > 0) {
          remaining--
          throw Error(
            'page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot',
          )
        }
        return page.screenshot({ type: 'jpeg' })
      },
    )
    t.after(() => preview.close())
    const initial = await preview.handle({ action: 'open', url, mobile: false })
    assert.ok(initial)
    assert.equal(captures, 2)
    remaining = 1
    const clicked = await preview.handle({ action: 'click', id: initial.id, x: 40, y: 40 })
    assert.equal(clicked?.title, '1')
    assert.equal(captures, 4)
    remaining = 2
    await assert.rejects(
      preview.handle({ action: 'open', url, mobile: true }),
      /Unable to capture screenshot/,
    )
    assert.equal(captures, 6)
    const restored = await preview.handle({ action: 'status' })
    assert.equal(restored?.id, initial.id)
    assert.equal(restored?.title, '1')
    assert.equal(restored?.controlId, initial.controlId)
  },
)

test(
  'a granted agent sees bounded diagnostics without messages or URLs and loses access on revoke',
  { timeout: 30000 },
  async (t) => {
    const url = await site(t, (req, res) => {
      if (req.url?.startsWith('/api/')) {
        res.writeHead(503)
        res.end('secretResponse')
        return
      }
      res.setHeader('Content-Type', 'text/html')
      res.end(`<title>Preview</title><body>Dashboard<script>
 for(let i=0;i<44;i++){ console.error('secretConsole');console.warn('secretRepeated') }
 fetch('/api/secretPath?private=secretQuery').then(()=>{throw new TypeError('secretException')})
 </script>`)
    })
    const preview = createPreview(() => [])
    t.after(() => preview.close())
    const first = await preview.handle({ action: 'open', mobile: false, url })
    assert.ok(first)
    let frame = first
    for (let i = 0; i < 20 && !frame.diagnostics?.some((r) => r.kind === 'exception'); i++) {
      await new Promise((r) => setTimeout(r, 60))
      frame = (await preview.handle({ action: 'status' }))!
    }
    assert.equal(frame.diagnostics?.length, 40)
    assert.ok(frame.diagnostics.some((r) => r.summary === 'Console warning' && r.location))
    assert.ok(frame.diagnostics.some((r) => r.summary.includes('503')))
    assert.ok(frame.diagnostics.some((r) => r.summary === 'Uncaught TypeError'))
    assert.doesNotMatch(JSON.stringify(frame.diagnostics), /secret|http:/)
    const session = preview.claim(frame, 'turn')
    const report = await session.call({ action: 'diagnostics' })
    assert.equal(report.length, 1)
    assert.match(report[0].text!, /Uncaught TypeError/)
    assert.match(report[0].text!, /HTTP 503/)
    assert.doesNotMatch(report[0].text!, /secret|http:/)
    const job = launch(
      process.cwd(),
      { prompt: 'Check diagnostic grant', access: 'read-only', effort: 'medium' },
      resolve('tests/fixtures/codex'),
      { workSession: true, browser: session, limits: { total: 8000 } },
    )
    while (!job.done) await once(job.updates, 'update')
    assert.equal(job.outcome, 'completed')
    assert.match(job.events.join(' '), /Browser · diagnostics/)
    assert.doesNotMatch(job.events.join(' '), /secret|HTTP 503/)
    await preview.handle({ action: 'revoke', id: first.id })
    await assert.rejects(session.call({ action: 'diagnostics' }), /revoked/)
    const next = await preview.handle({
      action: 'open',
      mobile: false,
      url: await site(t, (_, res) => res.end('clean')),
    })
    assert.deepEqual(next?.diagnostics, [])
  },
)

test('a work turn without a browser grant gets an actionable denial and no preview data', async () => {
  const job = launch(
    process.cwd(),
    { prompt: 'Check dormant browser', access: 'read-only', effort: 'medium' },
    resolve('tests/fixtures/codex'),
    { workSession: true, limits: { total: 8000 } },
  )
  while (!job.done) await once(job.updates, 'update')
  assert.equal(job.outcome, 'completed')
  assert.match(job.events.join(' '), /Unavailable/)
})
