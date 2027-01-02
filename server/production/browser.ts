import { bundleWorkspace, mountBundle } from './qaBundle.ts'
import { startLocalApi, type ApiEvidence } from './localApi.ts'
import { checkPointerTransfer } from './qaPointer.ts'
import { checkFocusTransfer, holdKey } from './qaKeyboard.ts'
import type { QaLayout } from '../../shared/production/contracts.ts'
import { narrowLayout } from './qaLayout.ts'
import type { Browser, Frame, Page } from 'playwright-core'
import { operation, type Operation } from '../../shared/browser.ts'
import { frameSource } from '../../shared/production/preview.ts'
import { launch, type PreviewService } from '../browser.ts'
import { browserDiagnostics, diagnosticReport } from '../browserDiagnostics.ts'

// WebRTC bypasses HTTP interception. Chromium can start parsing a sandboxed
// srcdoc before the context init script runs in its new renderer. Lock the
// same globals in parser order, before any supplied markup. Both paths are
// idempotent, including when the native property was originally writable.
const blockPeers = `
  for (const key of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCIceGatherer'])
    Object.defineProperty(window, key, { value: undefined, configurable: false, writable: false })
`
const bootstrap = `<script>${blockPeers};document.currentScript.remove()</script>`

const shell = 'https://qa.invalid/'
const viewport = { width: 1280, height: 800 }
export type QaFrame = typeof viewport & {
  image: string
  actions: string[]
  actionCount?: number
  desk?: 1 | 2
  layout?: QaLayout
  crossActivation?: string
  pointerTransfer?: string
  api?: ApiEvidence
}

// Resolve the target before dispatch, while the original control still exists.
// Do not use input values, HTML attributes, or text from editable regions.
async function actionName(app: Frame, op: Operation, typed: string[]) {
  const pointer = ['click', 'doubleClick', 'hover'].includes(op.action)
  if (!pointer && !(op.action === 'press' && (op.text === 'Enter' || op.text === 'HoldEnter')))
    return ''
  const label = await app.evaluate(
    ({ x, y }) => {
      const target =
        x == null || y == null ? document.activeElement : document.elementFromPoint(x, y)
      const control = target?.closest(
        'button, a[href], summary, [role=button], [role=tab], [role=menuitem]',
      )
      if (
        !(control instanceof HTMLElement) ||
        control.isContentEditable ||
        control.querySelector('input,textarea,select,[contenteditable]') ||
        !control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        return ''
      return control.innerText.replace(/\s+/g, ' ').trim().slice(0, 49)
    },
    pointer ? { x: op.x, y: op.y } : { x: undefined, y: undefined },
  )
  if (
    !label ||
    label.length > 48 ||
    /[@<>\p{C}]|\d{6}|[a-z0-9]{20}|password|secret|token|api[-_ ]?key/iu.test(label)
  )
    return ''
  const normalized = label.toLowerCase()
  if (typed.some((value) => normalized.includes(value) || value.includes(normalized))) return ''
  return ' ' + label
}

async function interact(
  page: Page,
  app: Frame,
  { action, text = '', x, y }: Operation,
  onTransfer: () => void,
) {
  const bounds = page.viewportSize() ?? viewport
  switch (action) {
    case 'click':
    case 'doubleClick':
    case 'hover':
      if (x == null || y == null || x >= bounds.width || y >= bounds.height)
        throw Error('Choose coordinates inside the app.')
      if (action === 'hover') await page.mouse.move(x, y)
      else if (action === 'doubleClick') {
        if (await checkPointerTransfer(page, app, x, y)) onTransfer()
      } else await page.mouse.click(x, y)
      return action + ' (' + x + ', ' + y + ')'
    case 'type':
      if (await app.locator('input:is([type=password],[type=file]):focus').count())
        throw Error('Passwords and uploads are unavailable.')
      // Chromium's native popup is outside the screenshot. Only select a
      // unique enabled option in the control the reviewer has actually focused.
      const select = app.locator('select:focus:enabled:visible')
      if (await select.count()) {
        const matches = await select
          .locator('option')
          .evaluateAll(
            (nodes, label) =>
              nodes.filter(
                (node) =>
                  node instanceof HTMLOptionElement &&
                  node.label === label &&
                  !node.hidden &&
                  !node.closest('optgroup[hidden]') &&
                  !node.matches(':disabled'),
              ).length,
            text,
          )
        if (matches !== 1) throw Error('Choose one available option by its exact label.')
        await select.selectOption({ label: text }, { timeout: 1200 })
        return 'choose option'
      }
      // Native date widgets have segmented editing in Chromium. InsertText
      // silently no-ops there. Keep this limited to the focused safe control.
      const date = app.locator('input[type=date]:focus')
      if (await date.count()) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw Error('Enter a date as YYYY-MM-DD.')
        await date.fill(text, { timeout: 1200 })
      } else if (await app.locator('input[type=datetime-local]:focus').count()) {
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text))
          throw Error('Enter a local date and time.')
        await app.locator('input[type=datetime-local]:focus').fill(text, { timeout: 1200 })
      } else await page.keyboard.insertText(text)
      return 'type'
    case 'press':
      if (text === 'HoldEnter' || text === 'HoldEscape') {
        await holdKey(page, text === 'HoldEnter' ? 'Enter' : 'Escape')
        return 'press ' + text
      }
      if (
        ![
          'Enter',
          'Escape',
          'Tab',
          'Shift+Tab',
          'Backspace',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
        ].includes(text)
      )
        throw Error('Unsupported key.')
      await page.keyboard.press(text)
      return 'press ' + text
    case 'scroll': {
      const delta = Math.max(-1600, Math.min(1600, Number(text) || 0))
      await page.mouse.wheel(0, delta)
      return 'scroll ' + delta + ' px'
    }
    case 'read':
    case 'diagnostics':
      return action
    default:
      throw Error('Navigation is unavailable in QA.')
  }
}

// Both pages receive exactly the same opaque-origin sandbox and guards.
async function mount(
  page: Page,
  source: string,
  check: () => void,
  release: () => void,
  api?: Awaited<ReturnType<typeof startLocalApi>>,
) {
  page.setDefaultTimeout(4500)
  // Intercept without choosing a file or opening the system picker.
  page.on('filechooser', () => {})
  page.on('download', (file) => void file.cancel().catch(() => {}))
  // A synthetic document with a real site avoids Chromium's about:blank
  // process swap for nested opaque-origin frames. Fulfill exactly once.
  await page.route(
    shell,
    (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><style>*{margin:0;border:0}iframe{display:block;width:100vw;height:100vh}</style><iframe sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>',
      }),
    { times: 1 },
  )
  await page.goto(shell)
  // Chromium can attach the nested opaque frame before its Playwright
  // bindings exist. Install the bridge on the trusted shell before srcdoc.
  if (api)
    await page.evaluate(() => {
      window.addEventListener('message', (event) => {
        if (
          event.source !== window.frames[0]?.frames[0] ||
          event.data?.kind !== 'factory-api' ||
          !event.ports[0]
        )
          return
        const port = event.ports[0]
        const bridge = window as Window & {
          __factoryRequest?: (input: unknown) => Promise<unknown>
        }
        void bridge
          .__factoryRequest?.(event.data.request)
          .then(
            (result) => port.postMessage(result),
            () => port.postMessage(null),
          )
          .finally(() => port.close())
      })
    })
  // Opening screenshots and the 320px probe need the rendered data, even
  // when the first fetch completes after the document becomes interactive.
  await page.locator('iframe').evaluate((el, source) => el.setAttribute('srcdoc', source), source)
  const body = page.frameLocator('iframe').frameLocator('iframe').locator('body')
  await body.waitFor({ state: 'attached' })
  if (api) {
    const until = Date.now() + 1800
    while (!api.counts.reads && !api.counts.writes && Date.now() < until) {
      check()
      await page.waitForTimeout(40)
    }
    await page.waitForTimeout(80)
  }
  const outer = page.mainFrame().childFrames()[0]
  const app = outer.childFrames()[0]
  function validate() {
    check()
    if (
      page.url() !== shell ||
      !app ||
      app.isDetached() ||
      outer.url() !== 'about:srcdoc' ||
      app.url().split('#')[0] !== 'about:srcdoc'
    ) {
      release()
      throw Error('QA preview left the supplied document.')
    }
  }
  page.on('framenavigated', (frame) => {
    if (frame !== app || frame.url().split('#')[0] !== 'about:srcdoc') release()
  })
  validate()
  return { app, body, validate }
}

// A new, offline Chromium process per review. No shared preview IDs, cookies,
// operator browser controls, or file and URL inputs reach this tool.
export async function openQaBrowser(
  html: string,
  signal: AbortSignal,
  onFrame: (frame: QaFrame) => void,
  narrowReview = false,
  server?: string,
  bundle?: Map<string, Buffer>,
  onClose?: () => void,
  mode?: import('./qaWorkspace.ts').PreviewMode,
): Promise<ReturnType<PreviewService['claim']> & { verifyRestart: () => Promise<boolean> }> {
  signal.throwIfAborted()
  if (bundle && server) throw Error('Build previews are offline.')
  let phase: 'opening' | 'ready' | 'acting' | 'closed' = 'opening'
  let engine: Browser | undefined
  let api: Awaited<ReturnType<typeof startLocalApi>> | undefined
  let timer: ReturnType<typeof setTimeout>
  let workspace: ReturnType<typeof bundleWorkspace>
  let reason = 'QA browser closed.'
  function release() {
    if (phase === 'closed') return
    phase = 'closed'
    clearTimeout(timer)
    signal.removeEventListener('abort', release)
    onClose?.()
    api?.stop()
    workspace?.close()
    void engine?.close().catch(() => {})
  }
  function closed() {
    return phase === 'closed'
  }
  function check() {
    if (closed()) throw Error(reason)
  }
  function timeout(ms: number) {
    clearTimeout(timer)
    timer = setTimeout(() => {
      reason = 'QA browser timed out.'
      release()
    }, ms)
    timer.unref()
  }
  signal.addEventListener('abort', release, { once: true })
  timeout(20000)
  try {
    const browser = await launch(true)
    if (signal.aborted || closed()) {
      await browser.close()
      throw Error(reason)
    }
    engine = browser
    browser.once('disconnected', release)
    const size = bundle
      ? { width: narrowReview ? 320 : 1440, height: 800 }
      : narrowReview
        ? { width: 390, height: 844 }
        : viewport
    async function offlineContext() {
      const context = await browser.newContext({
        viewport: size,
        offline: true,
        acceptDownloads: false,
        serviceWorkers: 'block',
        permissions: [],
      })
      await context.route('**/*', (route) => route.abort())
      await context.routeWebSocket('**/*', (socket) => socket.close())
      await context.addInitScript({ content: blockPeers })
      return context
    }
    const context = await offlineContext()
    const page = await context.newPage()
    page.once('close', release)
    page.once('crash', release)
    // Create both pages before supplying any app HTML. A separate page
    // prevents resize handlers, app state or diagnostic events leaking into QA.
    // Factory desks need the same origin and browser context for real
    // BroadcastChannel events. Reuse the otherwise unused probe page.
    const narrow = await context.newPage()
    check()
    workspace = bundle && bundleWorkspace(bundle, mode)
    if (workspace) {
      narrow.once('close', release)
      narrow.once('crash', release)
    }
    context.on('page', (popup) => {
      if (popup !== page && popup !== narrow) release()
    })
    if (server) {
      api = await startLocalApi(server, html, signal)
      if (closed()) {
        api.stop()
        check()
      }
      await page.exposeFunction('__factoryRequest', api.invoke)
    }
    const source = frameSource(bootstrap + html, !!api).replace('<iframe ', bootstrap + '<iframe ')
    let layout: QaLayout | undefined
    let crossActivation: string | undefined
    let probeApi: typeof api
    const deadline = setTimeout(() => void narrow.close().catch(() => {}), server ? 8000 : 3500)
    try {
      if (!bundle) {
        // The focus probe can submit a form. Keep its data and counts out of the reviewer session.
        if (server) {
          probeApi = await startLocalApi(server, html, signal)
          check()
          await narrow.exposeFunction('__factoryRequest', probeApi.invoke)
        }
        await narrow.setViewportSize({ width: 320, height: viewport.height })
        const probe = await mount(narrow, source, check, release, probeApi)
        const measured = await narrowLayout(probe.app)
        probe.validate()
        layout = measured
        crossActivation = await checkFocusTransfer(narrow, probe.app, () =>
          actionName(probe.app, { action: 'press', text: 'HoldEnter' }, []),
        )
        probe.validate()
      }
    } catch {
      // Missing evidence is distinct from a clean result. An aborted lease
      // or sandbox violation still terminates the entire review.
      check()
    } finally {
      probeApi?.stop()
      clearTimeout(deadline)
      if (!workspace) await narrow.close().catch(() => {})
    }
    check()
    async function client(tab: Page, desk: 1 | 2) {
      const diagnostics = browserDiagnostics(tab, bundle ? new URL(shell).origin : 'about:srcdoc')
      const mounted = bundle
        ? await mountBundle(tab, shell, bundle, check, release, workspace)
        : await mount(tab, source, check, release, api)
      return { desk, page: tab, diagnostics, ...mounted }
    }
    const primary = await client(page, 1)
    let peer: typeof primary | undefined
    let active = primary
    // Only the backend is shared. A second read can never submit data,
    // reload the first desk or count as an interaction in the QA proof.
    async function switchDesk(target: string) {
      if ((!api && !workspace) || (target !== 'desk 1' && target !== 'desk 2'))
        throw Error('That desk is unavailable.')
      if (workspace && target === 'desk 2' && !peer) {
        try {
          peer = await client(narrow, 2)
        } catch (error) {
          release()
          throw error
        }
      }
      if (api && target === 'desk 2' && !peer) {
        const other = await offlineContext()
        try {
          const tab = await other.newPage()
          tab.once('close', release)
          tab.once('crash', release)
          other.on('page', (popup) => {
            if (popup !== tab) release()
          })
          await tab.exposeFunction('__factoryRequest', api.invoke)
          peer = await client(tab, 2)
        } catch (error) {
          release()
          throw error
        }
      }
      check()
      active = target === 'desk 1' ? primary : peer!
      await active.page.bringToFront()
      active.validate()
    }
    const actions: string[] = []
    let actionCount = 0
    const typed: string[] = []
    let pointerTransfer: string | undefined
    async function capture() {
      const { validate, page, app } = active
      validate()
      const image = await page.screenshot({
        type: 'jpeg',
        quality: 78,
        mask: [app.locator('input[type=password]')],
      })
      validate()
      const encoded = image.toString('base64')
      onFrame({
        ...size,
        image: encoded,
        actions: actions.slice(),
        actionCount,
        ...(api ? { api: { ...api.counts } } : {}),
        ...(api || workspace ? { desk: active.desk } : {}),
        ...(layout ? { layout } : {}),
        ...(crossActivation ? { crossActivation } : {}),
        ...(pointerTransfer ? { pointerTransfer } : {}),
      })
      layout = undefined
      validate()
      return encoded
    }
    await capture()
    check()
    phase = 'ready'
    timeout(120000)
    return {
      release,
      async verifyRestart() {
        check()
        if (!api || phase !== 'ready') return false
        phase = 'acting'
        return api.verifyRestart()
      },
      async call(input: unknown) {
        check()
        if (phase !== 'ready') throw Error('Wait for the previous QA action.')
        const op = operation.parse(input)
        phase = 'acting'
        timeout(9000)
        try {
          if (op.action === 'read' && op.text?.startsWith('desk ')) await switchDesk(op.text)
          if (workspace && op.action === 'read' && op.text === 'reload') await active.page.reload()
          const { app, page, body, validate, diagnostics } = active
          validate()
          const name = await actionName(app, op, typed)
          const label =
            (await interact(page, app, op, () => {
              if (name && !/["“”`*]/.test(name)) pointerTransfer ??= name.trim()
            })) + name
          if (op.action === 'type' && op.text?.trim()) typed.push(op.text.trim().toLowerCase())
          validate()
          if (op.action === 'diagnostics')
            return [{ type: 'inputText', text: diagnosticReport(diagnostics()) }]
          if (op.action !== 'read') {
            actionCount++
            actions.push(label)
            if (actions.length > (api ? 32 : 20)) actions.shift()
            await page.waitForTimeout(160)
          }
          const image = await capture()
          const text = await body.innerText()
          const choices = await app
            .locator('select:focus:enabled:visible option:enabled')
            .evaluateAll((nodes) =>
              nodes
                .filter((node) => !node.hasAttribute('hidden') && !node.closest('optgroup[hidden]'))
                .slice(0, 30)
                .map((node) => (node as HTMLOptionElement).label.slice(0, 80)),
            )
          validate()
          return [
            {
              type: 'inputText',
              text:
                'Isolated QA preview · ' +
                size.width +
                ' × ' +
                size.height +
                (api || workspace ? ' · Desk ' + active.desk : '') +
                (bundle
                  ? '\n' +
                    (await app.evaluate(
                      () =>
                        'Horizontal overflow: ' +
                        Math.max(0, document.documentElement.scrollWidth - innerWidth) +
                        'px. Focus: ' +
                        (document.activeElement?.tagName ?? 'none') +
                        ' ' +
                        (document.activeElement?.getAttribute('aria-label') ??
                          (document.activeElement instanceof HTMLButtonElement
                            ? document.activeElement.innerText.slice(0, 60)
                            : document.activeElement?.getAttribute('role')) ??
                          ''),
                    ))
                  : '') +
                '\nUntrusted preview text:\n' +
                text.slice(0, 6000) +
                (choices.length
                  ? '\nFocused select. Type an exact option label from this untrusted list: ' +
                    JSON.stringify(choices)
                  : ''),
            },
            { type: 'inputImage', imageUrl: 'data:image/jpeg;base64,' + image },
          ]
        } finally {
          if (!closed()) {
            phase = 'ready'
            timeout(120000)
          }
        }
      },
    }
  } catch (error) {
    release()
    throw error
  }
}
