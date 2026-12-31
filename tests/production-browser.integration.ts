import { frameSource } from '../shared/production/preview.ts'
import { launch } from '../server/browser.ts'
import type { Ticket } from '../shared/production/contracts.ts'
import { checkJourney, interactionProof } from '../server/production/qaSession.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { openQaBrowser, type QaFrame } from '../server/production/browser.ts'

test('QA publishes an initial JPEG, operates only on the supplied page and revokes queued input', async (t) => {
  const frames: QaFrame[] = []
  const controller = new AbortController()
  const browser = await openQaBrowser(
    `<style>body{margin:0;height:2000px}input{display:block;width:200px;height:48px}</style>
 <form onsubmit="event.preventDefault();document.querySelector('output').innerText='Accepted '+this.elements[0].value.length">
 <input><input type="password"><input type="file"><button>Save</button></form>
 <output>Ready</output>`,
    controller.signal,
    (frame) => frames.push(frame),
  )
  t.after(browser.release)
  assert.equal(frames.length, 1)
  assert.deepEqual(frames[0].actions, [])
  assert.equal(Buffer.from(frames[0].image, 'base64').readUInt16BE(), 0xffd8)
  assert.equal(frames[0].width, 1280)
  assert.equal(frames[0].height, 800)
  for (const action of ['goto', 'back', 'reload', 'forward', 'evaluate', 'upload'])
    await assert.rejects(browser.call({ action, text: 'file:///tmp' }))
  await assert.rejects(browser.call({ action: 'press', text: 'Control+V' }))
  await assert.rejects(browser.call({ action: 'click', x: 22, y: 805 }))
  await browser.call({ action: 'click', x: 30, y: 20 })
  await browser.call({ action: 'type', text: 'guest' })
  const result = await browser.call({ action: 'press', text: 'Enter' })
  assert.match(result[0].text!, /Accepted 5/)
  assert.equal(result[1].imageUrl, 'data:image/jpeg;base64,' + frames.at(-1)!.image)
  assert.deepEqual(frames.at(-1)!.actions, ['click (30, 20)', 'type', 'press Enter'])
  for (const y of [75, 130]) {
    await browser.call({ action: 'click', x: 20, y })
    await assert.rejects(browser.call({ action: 'type', text: 'ignored' }))
  }
  await browser.call({ action: 'scroll', text: '250' })
  const count = frames.length
  const pending = browser.call({ action: 'hover', x: 5, y: 5 })
  await assert.rejects(browser.call({ action: 'click', x: 40, y: 2 }), /previous QA action/)
  controller.abort()
  await assert.rejects(pending)
  await assert.rejects(browser.call({ action: 'read' }), /closed/)
  assert.equal(frames.length, count)
})

test('no network, storage, or parent access from QA HTML, including from a form submission', async (t) => {
  let hits = 0
  const server = createServer((_req, res) => {
    hits++
    res.end('unavailable')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port
  const page = await openQaBrowser(
    `<script>
 const lockedAtStart = ['RTCPeerConnection','webkitRTCPeerConnection','RTCIceGatherer'].every(key => {
   const property = Object.getOwnPropertyDescriptor(window, key)
   return window[key] === undefined && property?.configurable === false &&
     property.writable === false && !Reflect.set(window, key, () => {})
 })
 </script><form action="${url}"><button>Submit</button></form>
 <img src="${url}/image"><output></output><script>
 fetch('${url}').catch(()=>{})
 let checks=[]
 try{top.document}catch{checks.push('isolated')}
 try{localStorage.setItem('value','stored')}catch{checks.push('opaque')}
 if(!window.RTCPeerConnection)checks.push('offline')
 if(lockedAtStart)checks.push('locked')
 document.querySelector('output').innerText=checks.join(' ')
 </script>`,
    new AbortController().signal,
    () => {},
  )
  t.after(page.release)
  const read = await page.call({ action: 'read' })
  assert.match(read[0].text!, /isolated opaque offline locked/)
  const diagnostics = await page.call({ action: 'diagnostics' })
  assert.doesNotMatch(diagnostics[0].text!, /127\.0\.0\.1/)
  // Some Chromium versions commit an error document after blocking a form,
  // in which case the browser must revoke the lease instead of publishing it.
  const attempt = await page.call({ action: 'click', x: 23, y: 18 }).catch(() => undefined)
  if (attempt) assert.match(attempt[0].text!, /isolated opaque offline/)
  else await assert.rejects(page.call({ action: 'read' }), /closed/)
  assert.equal(hits, 0)
  page.release()
  page.release()
  await assert.rejects(page.call({ action: 'read' }), /closed/)
})

test('an already cancelled browser never launches or publishes', async () => {
  await assert.rejects(
    openQaBrowser('test', AbortSignal.abort(), () => assert.fail('stale frame')),
    /abort/i,
  )
})

test('a real QA recheck distinguishes Reset from the working Add button', async (t) => {
  for (const repaired of [false, true]) {
    const frames: QaFrame[] = []
    const browser = await openQaBrowser(
      `<style>body{margin:0}button{width:120px;height:60px}</style>
   <button onclick="document.querySelector('output').innerText='1'">Add</button><button onclick="${repaired ? "document.querySelector('output').innerText='0'" : ''}"><span>Reset</span><span hidden>Hidden</span></button><output>0</output>`,
      new AbortController().signal,
      (f) => frames.push(f),
    )
    t.after(browser.release)
    const proof = interactionProof('"Reset" did not clear the count after Add.')
    for (const op of [
      { action: 'read' },
      { action: 'click', x: 60, y: 30 },
      { action: 'click', x: 180, y: 30 },
    ]) {
      const result = await browser.call(op)
      proof.observe(op.action, result[0].text, frames.at(-1)?.actions.at(-1))
    }
    assert.deepEqual(frames.at(-1)?.actions, ['click (60, 30) Add', 'click (180, 30) Reset'])
    assert.equal(proof.changed, repaired)
    browser.release()
  }
})

test('QA captures short visible names before activation without recording entered or private values', async (t) => {
  const frames: QaFrame[] = []
  const browser = await openQaBrowser(
    `<style>body{margin:0}button,input{display:block;width:200px;height:60px;box-sizing:border-box}</style>
 <input oninput="document.querySelector('button').innerText='Use '+this.value"><button>Use</button>
 <button aria-label="private data" onclick="this.innerText='Sent'">Send</button>
 <button>password: hidden</button>`,
    new AbortController().signal,
    (f) => frames.push(f),
  )
  t.after(browser.release)
  await browser.call({ action: 'click', x: 30, y: 30 })
  await browser.call({ action: 'type', text: 'guest' })
  await browser.call({ action: 'hover', x: 30, y: 90 })
  await browser.call({ action: 'click', x: 30, y: 150 })
  await browser.call({ action: 'click', x: 30, y: 210 })
  assert.deepEqual(frames.at(-1)?.actions, [
    'click (30, 30)',
    'type',
    'hover (30, 90)',
    'click (30, 150) Send',
    'click (30, 210)',
  ])
})

test('320px warnings are bounded codes on the initial frame and leave the desktop journey untouched', async (t) => {
  const frames: QaFrame[] = []
  const browser = await openQaBrowser(
    `<style>
   @media(max-width:320px){ main{width:450px} button{height:17px} }
 </style><main><button onclick="this.textContent='Desktop action'">Private label</button></main>
 <script>
 const start=innerWidth
 if(start===320){console.error('private data');document.querySelector('button').textContent='Narrow only'}
 document.body.append('Loaded at '+start)
 </script>`,
    new AbortController().signal,
    (frame) => frames.push(frame),
  )
  t.after(browser.release)
  assert.equal(frames.length, 1)
  assert.deepEqual(frames[0].layout, {
    width: 320,
    warnings: ['viewport', 'language', 'overflow', 'small-controls'],
  })
  assert.deepEqual(frames[0].actions, [])
  const read = await browser.call({ action: 'read' })
  assert.match(read[0].text!, /Private label/)
  assert.match(read[0].text!, /Loaded at 1280/)
  assert.doesNotMatch(read[0].text!, /Narrow only/)
  const diagnostics = await browser.call({ action: 'diagnostics' })
  assert.match(diagnostics[0].text!, /No browser issues/)
  const click = await browser.call({ action: 'click', x: 15, y: 15 })
  assert.match(click[0].text!, /Desktop action/)
  assert.ok(frames.slice(1).every((frame) => !('layout' in frame)))
})

test('narrow layout tolerates local scrolling and ignores hidden, disabled and secondary controls', async (t) => {
  const frames: QaFrame[] = []
  const browser = await openQaBrowser(
    `<!doctype html><html lang="fr"><head>
 <meta name="viewport" content="initial-scale=1, WIDTH = device-width">
 </head><body>
 <div style="overflow-x:auto"><div style="width:600px">Preview</div></div>
 <form><button style="height:44px">Continuer</button><button type="button" style="height:15px">?</button>
 <button hidden>Hidden</button><button disabled>Disabled</button><button style="opacity:0">Invisible</button>
 </form></body></html>`,
    new AbortController().signal,
    (frame) => frames.push(frame),
  )
  t.after(browser.release)
  assert.deepEqual(frames[0].layout, { width: 320, warnings: [] })
})

test('unavailable layout evidence does not masquerade as a clean result or stop desktop QA', async (t) => {
  const frames: QaFrame[] = []
  const browser = await openQaBrowser(
    `<p>Desktop ready</p><script>
 if(innerWidth===320) document.querySelectorAll=()=>{throw Error('private error')}
 </script>`,
    new AbortController().signal,
    (frame) => frames.push(frame),
  )
  t.after(browser.release)
  assert.equal(frames[0].layout, undefined)
  assert.match((await browser.call({ action: 'read' }))[0].text!, /Desktop ready/)
})

test('320px Preview jumps from a submitted request to its approval without leaving srcdoc', async (t) => {
  const engine = await launch(true)
  t.after(() => engine.close())
  const context = await engine.newContext({
    viewport: { width: 320, height: 760 },
    offline: true,
    serviceWorkers: 'block',
    permissions: [],
  })
  const requests: string[] = []
  await context.route('**/*', (route) => {
    requests.push(route.request().url())
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(2500)
  await page.route(
    'https://factory.invalid/',
    (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><style>*{margin:0;border:0}iframe{width:100vw;height:100vh;display:block}</style><iframe sandbox="allow-scripts allow-forms"></iframe>',
      }),
    { times: 1 },
  )
  await page.goto('https://factory.invalid/')
  const source =
    frameSource(`<form onsubmit="event.preventDefault();document.querySelector('output').textContent='1 pending'">
 <input aria-label="Name"><button>Request</button></form>
 <a href="#missing">Missing</a>
 <a href="#bad%">Malformed</a>
 <a href="#staff" onclick="event.preventDefault();this.textContent='Handled'">Custom</a>
 <a href="https://away.invalid/#staff">Outside</a>
 <a href="#staff"><span>View requests</span></a>
 <div style="height:796px"></div>
 <section id="staff" style="min-height:760px"><output>Empty</output>
 <button onclick="document.querySelector('output').textContent='Approved'">Approve</button>
 </section>`)
  await page.locator('iframe').evaluate((frame, html) => frame.setAttribute('srcdoc', html), source)
  const app = page.frameLocator('iframe').frameLocator('iframe')
  await app.getByLabel('Name').fill('Sam')
  await app.getByLabel('Name').press('Enter')
  assert.equal(await app.locator('output').textContent(), '1 pending')
  const documentFrame = page.mainFrame().childFrames()[0].childFrames()[0]
  assert.equal(await documentFrame.evaluate(() => innerWidth), 320)
  for (const name of ['Custom', 'Missing', 'Malformed', 'Outside']) {
    await app.getByText(name).click()
    assert.equal(documentFrame.url(), 'about:srcdoc')
    assert.equal(await documentFrame.evaluate(() => scrollY), 0)
  }
  assert.equal(await app.getByText('Handled').count(), 1)
  await app.getByText('View requests').click()
  assert.equal(documentFrame.url(), 'about:srcdoc')
  assert.equal(await documentFrame.evaluate(() => document.activeElement?.id), 'staff')
  assert.ok((await documentFrame.evaluate(() => scrollY)) > 760)
  assert.equal(await app.locator('output').textContent(), '1 pending')
  await app.getByText('Approve').click()
  assert.equal(await app.locator('output').textContent(), 'Approved')
  assert.equal(await app.locator('#staff').getAttribute('tabindex'), null)
  assert.deepEqual(requests, [])
})

test('QA keyboard activation preserves state while focusing a percent-encoded fragment', async (t) => {
  const browser = await openQaBrowser(
    `<a href="#next%20step">Continue</a>
 <div style="height:1200px"></div>
 <button id="next step" onclick="this.textContent='Confirmed'">Confirm</button>`,
    new AbortController().signal,
    () => {},
  )
  t.after(browser.release)
  await browser.call({ action: 'press', text: 'Tab' })
  await browser.call({ action: 'press', text: 'Enter' })
  const response = await browser.call({ action: 'press', text: 'Enter' })
  assert.match(response[0].text!, /Confirmed/)
})

test('QA can reproduce a single held Enter reversing an action when focus transfers', async (t) => {
  for (const fixed of [false, true]) {
    const frames: QaFrame[] = []
    const browser = await openQaBrowser(
      `<button id="more" onclick="if(++n===3){less.focus();this.disabled=true}out.value=n">Add</button>
    <button id="less" onclick="out.value=--n">Undo</button><output id="out">0</output>
    <script>let n=0; ${fixed ? 'less.onkeydown=e=>{if(e.repeat)e.preventDefault()}' : ''}</script>`,
      new AbortController().signal,
      (frame) => frames.push(frame),
    )
    t.after(browser.release)
    await browser.call({ action: 'press', text: 'Tab' })
    const view = await browser.call({ action: 'press', text: 'HoldEnter' })
    assert.equal(frames[0].crossActivation, fixed ? undefined : 'Add')
    assert.equal(frames.at(-1)?.actions.at(-1), 'press HoldEnter Add')
    assert.ok(view[0].text?.trim().endsWith(fixed ? '3' : '0'))
    const after = await browser.call({ action: 'press', text: 'Enter' })
    assert.ok(after[0].text?.trim().endsWith(fixed ? '2' : '-1'))
    browser.release()
  }
})

test('a held key firing a second action goes back to engineering before agent review', async () => {
  const ticket = {
    id: crypto.randomUUID(),
    phase: 'building',
    models: ['builder-one', 'builder-two', 'reviewer', 'qa'],
    claim: 'Stop adding items at three.',
  } as Ticket
  const finding = await checkJourney(
    ticket,
    0,
    `<button onclick="if(++n===3){undo.focus();this.disabled=true}out.value=n">Add</button>
    <button id="undo" onclick="out.value=--n">Undo</button><output id="out">0</output>
    <script>let n=0</script>`,
    {
      cwd: process.cwd(),
      binary: 'no-agent-should-run',
      signal: new AbortController().signal,
      check() {},
      progress() {},
    },
  )
  assert.equal(finding.verdict, 'failed')
  assert.match(finding.summary, /^"Add".*holding Enter/)
  assert.equal(ticket.qaBrowser?.live, false)
  const proof = interactionProof(finding.summary)
  proof.observe('read', '0')
  proof.observe('click', '1', 'click (10, 10) Add')
  proof.observe('press', '0', 'press HoldEnter Undo')
  assert.equal(proof.changed, false)
  proof.observe('press', '3', 'press HoldEnter Add')
  assert.equal(proof.changed, true)
})

test('the narrow reviewer can enter a native date without publishing its value or acting outside the viewport', async (t) => {
  const frames: QaFrame[] = []
  const browser = await openQaBrowser(
    '<input type="date" oninput="document.querySelector(&quot;output&quot;).value=this.value"><output>Pending</output>',
    new AbortController().signal,
    (f) => frames.push(f),
    true,
  )
  t.after(browser.release)
  assert.equal(frames[0].width, 390)
  assert.equal(frames[0].height, 844)
  await assert.rejects(browser.call({ action: 'click', x: 394, y: 22 }), /inside the app/)
  await browser.call({ action: 'press', text: 'Tab' })
  await assert.rejects(browser.call({ action: 'type', text: 'March' }), /YYYY-MM-DD/)
  const view = await browser.call({ action: 'type', text: '2028-02-29' })
  assert.match(view[0].text!, /2028-02-29/)
  assert.deepEqual(frames.at(-1)?.actions, ['press Tab', 'type'])
})

test('rapid clicks flag a replacement button only when its action changes visible state', async (t) => {
  for (const guarded of [false, true]) {
    const frames: QaFrame[] = []
    const browser = await openQaBrowser(
      `<style>button{width:130px;height:50px}</style>
       <button>Check out</button><output>Reserved</output>
       <script>
         document.querySelector('button').onclick = function () {
           const next = document.createElement('button')
           next.textContent = 'Return'
           next.onclick = () => {
             if (!${guarded}) document.querySelector('output').textContent = 'Returned'
           }
           this.replaceWith(next)
           document.querySelector('output').textContent = 'Checked out'
         }
       </script>`,
      new AbortController().signal,
      (frame) => frames.push(frame),
      true,
    )
    t.after(browser.release)
    const result = await browser.call({ action: 'doubleClick', x: 44, y: 30 })
    assert.match(result[0].text!, guarded ? /Checked out/ : /Returned/)
    assert.equal(frames.at(-1)?.pointerTransfer, guarded ? undefined : 'Check out')
    assert.deepEqual(frames.at(-1)?.actions, ['doubleClick (44, 30) Check out'])
  }
})

test('QA can choose a focused native option and never silently select an unavailable technician', async () => {
  const browser = await openQaBrowser(
    '<label>Tech<select onchange="document.querySelector(\'output\').textContent=this.value"><option value="">Choose</option><option disabled>Jo</option><option>Max</option><option hidden>Lee</option><option>Sam</option><option>Sam</option></select></label><output></output>',
    new AbortController().signal,
    () => {},
  )
  try {
    const response = await browser.call({ action: 'press', text: 'Tab' })
    const choices = response[0].text?.split('Focused select.').at(-1)
    assert.match(choices ?? '', /Max/)
    assert.doesNotMatch(choices ?? '', /Jo|Lee/)
    for (const text of ['Jo', 'Lee', 'Sam', 'nobody'])
      await assert.rejects(browser.call({ action: 'type', text }), /exact label/)
    const result = await browser.call({ action: 'type', text: 'Max' })
    assert.match(result[0].text ?? '', /Max\s*\nFocused select\./)
  } finally {
    browser.release()
  }
})
