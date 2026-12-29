import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

test(
  'Ask Codex waits for flushed input and close supersedes outstanding frames',
  { timeout: 60000 },
  async (t) => {
    const bundle = await build({
      write: false,
      bundle: true,
      jsx: 'automatic',
      loader: { '.css': 'empty' },
      stdin: {
        loader: 'tsx',
        resolveDir: process.cwd(),
        contents: `
        import { StrictMode } from 'react'
        import { createRoot } from 'react-dom/client'
        import { PreviewBrowser } from './src/workspace/PreviewBrowser'
        import { hydrate } from './src/workspace/storage'
        const start = draft => document.title += draft.title
        hydrate().then(() => {
          createRoot(document.querySelector('main')).render(<StrictMode><PreviewBrowser start={start} /></StrictMode>)
        })
      `,
      },
    })
    const options = { chromiumSandbox: true, headless: true }
    const engine = await chromium
      .launch({ ...options, channel: 'chrome' })
      .catch(() => chromium.launch(options))
    t.after(() => engine.close())
    const page = await engine.newPage()
    page.setDefaultTimeout(10000)
    const preview = {
      id: 'test',
      controlId: 'operator',
      title: 'Before',
      image: 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
      width: 390,
      height: 844,
      controlled: false,
      events: [],
      url: 'http://127.0.0.1:3000/',
    }
    const rootPin = '0123456789abcdef01234567'
    let phase: 'unbound' | 'pinned' | 'ready' | 'closed' = 'unbound'
    const inputs: string[] = []
    let release!: () => void
    const wait = () =>
      new Promise<void>((resolve) => {
        release = resolve
      })
    let pending = wait()
    await page.route('**/*', async (route) => {
      const request = route.request()
      if (request.isNavigationRequest())
        return route.fulfill({
          contentType: 'text/html',
          body: '<meta name="factory-server"><main></main>',
        })
      const path = new URL(request.url()).pathname
      const pin = request.headers()['x-factory-root']
      if (phase === 'unbound') {
        assert.equal(path, '/api/info')
        assert.equal(pin, undefined)
        phase = 'pinned'
        return route.fulfill({ json: { rootPin } })
      }
      assert.equal(pin, rootPin)
      if (phase === 'pinned') {
        assert.equal(path, '/api/state')
        phase = 'ready'
        return route.fulfill({ json: {} })
      }
      assert.equal(path, '/api/browser')
      const { action, operations } = request.postDataJSON()
      if (phase === 'closed') assert.equal(action, 'status')
      if (action === 'close') phase = 'closed'
      if (action === 'input') {
        inputs.push(operations[0].text)
        await pending
        if (operations[0].text === 'x')
          return route.fulfill({ status: 409, json: { error: 'Preview control has changed.' } })
        preview.title = operations[0].text
        return route.fulfill({ json: preview })
      }
      return route.fulfill({ json: phase === 'closed' ? null : preview })
    })
    await page.goto('http://127.0.0.1:3000/')
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const screen = page.getByLabel('Interactive local preview')
    const ask = page.getByRole('button', { name: 'Ask Codex', exact: true })
    await screen.press('a')
    assert.equal(new URL(page.url()).hash, '#root=' + rootPin)
    await ask.click()
    assert.equal(await page.title(), '')
    release()
    await page.waitForFunction(() => document.title === 'Check a')
    pending = wait()
    await screen.press('x')
    await ask.click()
    release()
    await page.getByRole('alert').filter({ hasText: 'Preview control has changed.' }).waitFor()
    assert.equal(await page.title(), 'Check a')
    pending = wait()
    await screen.press('b')
    await screen.press('Enter')
    await screen.press('c')
    await screen.press('Enter')
    await page.getByRole('button', { name: 'Close preview' }).click()
    await page.getByText('Open a local app').waitFor()
    const response = page.waitForResponse((r) => r.request().postDataJSON().action === 'input')
    release()
    await response
    await page.waitForResponse((r) => r.request().postDataJSON().action === 'status')
    assert.deepEqual(inputs, ['a', 'x', 'b'])
    assert.equal(await screen.count(), 0)
    assert.equal(await page.title(), 'Check a')
  },
)
