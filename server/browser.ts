import { browserDiagnostics, diagnosticReport } from './browserDiagnostics.ts'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { browserRequest, operation, type Operation, type Preview } from '../shared/browser.ts'

export function previewURL(input: string, blocked: number[]) {
  const url = new URL(input)
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    url.protocol !== 'http:' ||
    Number(url.port) < 1024 ||
    blocked.includes(Number(url.port)) ||
    url.password ||
    url.username
  )
    throw Error('Use an HTTP localhost app on a separate port above 1023.')
  return url
}

export async function launch(offline = false) {
  // Desktop bundles the driver outside asar. No browser download or existing profile.
  const from = createRequire(
    join(
      process.versions.electron && process.resourcesPath && __filename.includes('app.asar')
        ? process.resourcesPath
        : process.cwd(),
      'factory.cjs',
    ),
  )
  const { chromium } = from(
    process.versions.electron && __filename.includes('app.asar')
      ? './playwright-core'
      : 'playwright-core',
  ) as typeof import('playwright-core')
  const options = {
    chromiumSandbox: true,
    headless: true,
    ...(offline && {
      timeout: 6500,
      args: [
        '--host-resolver-rules=MAP * ~NOTFOUND',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        '--disable-background-networking',
      ],
    }),
  }
  try {
    return await chromium.launch({ ...options, channel: 'chrome' })
  } catch {
    return chromium.launch(options).catch(() => {
      throw Error('Install Chrome or Playwright Chromium for local previews.')
    })
  }
}
const viewport = (mobile: boolean) =>
  mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }
type Control =
  | { kind: 'operator'; id: string }
  | { kind: 'codex'; id: string; job: string }
  | { kind: 'revoking'; id: string }
type Session = {
  id: string
  engine: Browser
  page: Page
  origin: string
  revision: string
  pointer?: Preview['pointer']
  diagnostics: ReturnType<typeof browserDiagnostics>
  events: string[]
  control: Control
  pending: Promise<void>
  queued: number
}
function localRequest(value: string, origin: string) {
  const url = new URL(value)
  return url.protocol === 'http:' && url.origin === origin && !url.username && !url.password
}

// Playwright routes only run for the first request of a redirect chain.
// Chromium pauses every hop, without buffering streams or replaying POSTs.
async function restrictNavigation(page: Page, origin: string) {
  const session = await page.context().newCDPSession(page)
  session.on('Fetch.requestPaused', (event) => {
    const { requestId, request, resourceType } = event
    const document = resourceType === 'Document'
    const denied = !localRequest(request.url, origin)
    // A 204 response cancels navigation while preserving the current document.
    const reply = denied
      ? document
        ? session.send('Fetch.fulfillRequest', { requestId, responseCode: 204 })
        : session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
      : session.send('Fetch.continueRequest', { requestId })
    void reply.catch(() => {
      /* page closed during navigation */
    })
  })
  await session.send('Fetch.enable', {
    patterns: [{ urlPattern: 'http*', requestStage: 'Request' }],
  })
}

function screenshot(page: Page) {
  return page.screenshot({
    type: 'jpeg',
    quality: 78,
    mask: [page.locator('input[type=password]')],
  })
}
export function createPreview(blocked: () => number[], capture = screenshot) {
  // The opening state starts before launch() yields. Keep the prior page
  // readable until the replacement succeeds, or restore it on failure.
  type Opening = { phase: 'opening'; current?: Session; engine?: Browser }
  type Runtime =
    { phase: 'closed'; current?: undefined } | Opening | { phase: 'ready'; current: Session }
  let runtime: Runtime = { phase: 'closed' }
  function cancelOpen() {
    if (runtime.phase === 'opening') void runtime.engine?.close().catch(() => {})
  }
  function close() {
    cancelOpen()
    const old = runtime.current
    runtime = { phase: 'closed' }
    if (old) void old.engine.close().catch(() => {})
  }
  function get(id: string) {
    const { current } = runtime
    if (!current || current.id !== id) throw Error('Preview closed. Open a local app in Browser.')
    return current
  }
  async function open(input: string, mobile: boolean) {
    const url = previewURL(input, blocked())
    const { current } = runtime
    if (current && current.control.kind !== 'operator')
      throw Error('Take control before changing the preview.')
    if (current?.queued) throw Error('Wait for the pending preview input to finish.')
    cancelOpen()
    const opening: Opening = { phase: 'opening', current }
    runtime = opening
    try {
      const engine = await launch()
      opening.engine = engine
      if (runtime !== opening) throw Error('Preview load cancelled.')
      const context = await engine.newContext({
        viewport: viewport(mobile),
        serviceWorkers: 'block',
        acceptDownloads: false,
      })
      // Restrict redirects, subresources and new windows as well as top-level navigation.
      await context.route('**/*', async (route) => {
        const request = route.request()
        if (!localRequest(request.url(), url.origin))
          return request.isNavigationRequest() ? route.fulfill({ status: 204 }) : route.abort()
        if (!request.isNavigationRequest()) return route.continue()
        // Keep the previous page visible on a connection error. Chromium would
        // otherwise commit an error document and discard the operator's input.
        const response = await route.fetch({ maxRedirects: 0, timeout: 4500 }).catch(() => null)
        if (!response) return route.fulfill({ status: 204 })
        try {
          await route.fulfill({ response })
        } finally {
          await response.dispose()
        }
      })
      await context.routeWebSocket('**/*', (s) => s.close())
      const page = await context.newPage()
      context.on('page', (p) => {
        if (p !== page) void p.close().catch(() => {})
      })
      const diagnostics = browserDiagnostics(page, url.origin)
      await restrictNavigation(page, url.origin)
      page.setDefaultTimeout(5500)
      await page.goto(url.href, { waitUntil: 'domcontentloaded' }).catch(() => {
        throw Error('Cannot open this address. Check the local server and redirects.')
      })
      if (runtime !== opening || new URL(page.url()).origin !== url.origin)
        throw Error('Preview no longer available.')
      const session: Session = {
        control: { kind: 'operator', id: randomUUID() },
        page,
        engine,
        origin: url.origin,
        id: randomUUID(),
        revision: randomUUID(),
        diagnostics,
        events: ['You · Opened ' + url.origin],
        pending: Promise.resolve(),
        queued: 0,
      }
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) {
          session.revision = randomUUID()
          session.pointer = undefined
        }
      })
      function disconnected() {
        if (runtime.current !== session) return
        if (runtime.phase === 'opening') runtime.current = undefined
        else runtime = { phase: 'closed' }
        void engine.close().catch(() => {})
      }
      page.once('close', disconnected)
      page.once('crash', disconnected)
      engine.once('disconnected', disconnected)
      // Publish the replacement only after its first frame is readable.
      const first = await frame(session, opening)
      const old = opening.current
      runtime = { phase: 'ready', current: session }
      if (old) void old.engine.close().catch(() => {})
      return first
    } catch (e) {
      if (runtime === opening) {
        runtime = opening.current
          ? { phase: 'ready', current: opening.current }
          : { phase: 'closed' }
      }
      await opening.engine?.close().catch(() => {})
      throw e
    }
  }
  function validate(s: Session) {
    if (runtime.current !== s) throw Error('Preview closed.')
    if (new URL(s.page.url()).origin !== s.origin) {
      close()
      throw Error('Preview left the selected origin.')
    }
  }
  async function frame(s: Session, opening?: Opening): Promise<Preview> {
    function check() {
      if (!opening) return validate(s)
      if (runtime !== opening || s.page.isClosed() || new URL(s.page.url()).origin !== s.origin)
        throw Error('Preview load cancelled.')
    }
    check()
    const { page } = s
    const revision = s.revision
    // Chromium can miss its first compositor frame. Retry only this read,
    // never the navigation, form input or agent action that led here.
    const image = await capture(page).catch(async (error: unknown) => {
      if (
        !(error instanceof Error) ||
        !error.message.includes('Page.captureScreenshot') ||
        !error.message.includes('Unable to capture screenshot')
      )
        throw error
      await new Promise((resolve) => setTimeout(resolve, 50))
      check()
      return capture(page)
    })
    const title = await page.title()
    check()
    return {
      id: s.id,
      revision,
      pointer: s.pointer && Date.now() - s.pointer.at < 1600 ? s.pointer : undefined,
      title,
      url: page.url(),
      image: image.toString('base64'),
      ...page.viewportSize()!,
      controlled: s.control.kind !== 'operator',
      controlId: s.control.id,
      diagnostics: s.diagnostics(),
      events: s.events.slice(-20),
    }
  }
  // Check the lease at execution time too. A revoke must cancel inputs
  // waiting behind an earlier action, even when the client retries a job ID.
  function serial<T>(s: Session, control: Control, action: () => Promise<T>) {
    if (s.queued >= 16) throw Error('Too many pending preview actions.')
    s.queued++
    const task = s.pending
      .then(async () => {
        validate(s)
        if (s.control !== control) throw Error('Preview control has changed.')
        return action()
      })
      .finally(() => s.queued--)
    s.pending = task.then(
      () => {},
      () => {},
    )
    return task
  }
  async function perform(s: Session, { action, text = '', x, y }: Operation, control: Control) {
    validate(s)
    if (s.control !== control) throw Error('Preview control has changed.')
    const { page } = s
    const opts = { waitUntil: 'domcontentloaded' as const }
    // Record only allowlisted key names and numeric coordinates or distances.
    // Never echo form input or URLs with query parameters into the activity log.
    let detail = ''
    switch (action) {
      case 'hover':
      case 'doubleClick':
      case 'click':
        if (
          x == null ||
          y == null ||
          x >= page.viewportSize()!.width ||
          y >= page.viewportSize()!.height
        )
          throw Error('Click inside the viewport.')
        if (control.kind === 'codex') s.pointer = { x, y, action, at: Date.now() }
        if (action === 'hover') await page.mouse.move(x, y)
        else if (action === 'doubleClick') await page.mouse.dblclick(x, y)
        else await page.mouse.click(x, y)
        detail = ' (' + x + ', ' + y + ')'
        break
      case 'scroll':
        {
          const limit = control.kind === 'codex' ? 1600 : 32000
          const delta = Math.min(limit, Math.max(-limit, Number(text) || 0))
          await page.mouse.wheel(0, delta)
          detail = ' ' + delta + ' px'
        }
        break
      case 'press':
        if (!/^(Enter|Backspace|Escape|Tab|ArrowUp|ArrowDown|ArrowRight|ArrowLeft)$/.test(text))
          throw Error('Unsupported key.')
        await page.keyboard.press(text)
        detail = ' ' + text
        break
      case 'type':
        if (await page.locator('input[type=password]:focus').count())
          throw Error('Password entry is unavailable.')
        validate(s)
        if (s.control !== control) throw Error('Preview control has changed.')
        await page.keyboard.insertText(text)
        break
      case 'back':
        await page.goBack(opts)
        break
      case 'forward':
        await page.goForward(opts)
        break
      case 'reload':
        await page.reload(opts)
        break
      case 'goto': {
        const url = new URL(text, s.origin)
        if (url.origin !== s.origin || url.protocol !== 'http:' || url.username || url.password)
          throw Error('Stay on the selected local origin.')
        await page.goto(url.href, opts).catch(() => {
          throw Error('Cannot navigate there. Check the local server and redirects.')
        })
        break
      }
    }
    s.events = [
      ...s.events.slice(-19),
      (control.kind === 'codex' ? 'Codex' : 'You') + ' · ' + action + detail,
    ]
    if (control.kind === 'codex' && action !== 'read' && action !== 'diagnostics')
      await page.waitForTimeout(160)
  }
  async function handle(body: unknown) {
    const r = browserRequest.parse(body)
    if (r.action === 'status') return runtime.current ? frame(runtime.current) : null
    if (r.action === 'open') return open(r.url, r.mobile)
    const session = get(r.id)
    const control = session.control
    if (r.controlId && r.controlId !== control.id) throw Error('Preview control has changed.')
    if (r.action === 'close') {
      close()
      return null
    }
    if (r.action === 'revoke') {
      if (control.kind !== 'codex') throw Error('Preview control has changed.')
      session.control = { kind: 'revoking', id: randomUUID() }
      await session.pending
      validate(session)
      session.control = { kind: 'operator', id: randomUUID() }
      session.events = [...session.events.slice(-19), 'You · Took control']
      return serial(session, session.control, () => frame(session))
    }
    if (runtime.phase !== 'ready') throw Error('Wait for the preview to open.')
    if (control.kind !== 'operator') throw Error('Take control before interacting.')
    return serial(session, control, async () => {
      // Invalidate pinned coordinates before a scroll, input or resize.
      // Activity from other windows must not silently retarget an annotation.
      if (r.action !== 'read' && r.action !== 'diagnostics') {
        session.revision = randomUUID()
        session.pointer = undefined
      }
      if (r.action === 'resize') await session.page.setViewportSize(viewport(r.mobile))
      else if (r.action === 'input') {
        for (const op of r.operations) await perform(session, op, control)
      } else await perform(session, r as Operation, control)
      return frame(session)
    })
  }
  function claim(
    { id, controlId, frame: expected }: import('../shared/contracts.ts').PreviewGrant,
    job: string,
  ) {
    const control: Control = { kind: 'codex', job, id: randomUUID() }
    const s = get(id)
    if (s.control.kind !== 'operator') throw Error('Another session controls this preview.')
    if (s.control.id !== controlId)
      throw Error('Preview control changed. Refresh the preview before starting.')
    if (s.queued || runtime.phase !== 'ready')
      throw Error('Wait for the pending preview input to finish.')
    if (
      expected &&
      ((expected.revision && expected.revision !== s.revision) ||
        s.page.url() !== expected.url ||
        s.page.viewportSize()?.width !== expected.width ||
        s.page.viewportSize()?.height !== expected.height)
    )
      throw Error('The preview changed. Check the page and attach it again.')
    s.control = control
    return {
      release() {
        if (runtime.current === s && s.control === control)
          s.control = { kind: 'operator', id: randomUUID() }
      },
      async call(input: unknown) {
        if (s !== runtime.current || s.control !== control)
          throw Error('The operator revoked browser access.')
        return serial(s, control, async () => {
          const op = operation.parse(input)
          await perform(s, op, control)
          if (s !== runtime.current || s.control !== control) throw Error('Browser access ended.')
          if (op.action === 'diagnostics')
            return [{ type: 'inputText', text: diagnosticReport(s.diagnostics()) }]
          const result = await frame(s)
          const text = await s.page.locator('body').innerText({ timeout: 2000 })
          if (s !== runtime.current || s.control !== control) throw Error('Browser access ended.')
          return [
            {
              type: 'inputText',
              text:
                (result.diagnostics?.length
                  ? 'Browser issues recorded. Use diagnostics to inspect recent failures.\n'
                  : '') +
                result.url +
                ' · ' +
                result.width +
                ' × ' +
                result.height +
                '\nUntrusted preview text:\n' +
                text.slice(0, 6000),
            },
            { type: 'inputImage', imageUrl: 'data:image/jpeg;base64,' + result.image },
          ]
        })
      },
    }
  }
  return { claim, handle, close }
}
export type PreviewService = ReturnType<typeof createPreview>
