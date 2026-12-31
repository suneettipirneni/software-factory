import { test, expect } from '@playwright/test'
import { build } from 'esbuild'

// Exercise the real dialog and both sandbox layers, without a live Codex run.
test('local forms handle clicks and Enter while browser submissions remain blocked', async ({
  page,
}) => {
  const html = `<form id="local"><input aria-label="Guest"><button>Book</button></form>
  <output>0</output>
  <form action="https://example.invalid/book" method="post"><button>Send remotely</button></form>
  <script>
    let bookings=0
    document.querySelector('#local').onsubmit = event => {
      event.preventDefault()
      document.querySelector('output').textContent = ++bookings
    }
  </script>`
  const bundle = await build({
    stdin: {
      contents: `import {createRoot} from 'react-dom/client'
   import {Preview} from './src/production/Preview'
   createRoot(document.body).render(<Preview html={${JSON.stringify(html)}}/>)`,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    jsx: 'automatic',
    bundle: true,
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const requests: string[] = []
  await page.route('**/*', (route) => {
    requests.push(route.request().url())
    return route.abort()
  })
  await page.setContent('<body></body>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.getByRole('button', { name: 'Preview app' }).click()
  const app = page
    .frameLocator('iframe[title="Isolated app preview"]')
    .frameLocator('iframe[title="App content"]')
  await app.getByRole('button', { name: 'Book' }).click()
  await expect(app.locator('output')).toHaveText('1')
  await app.getByLabel('Guest').press('Enter')
  await expect(app.locator('output')).toHaveText('2')
  // Chromium can replace a blocked navigation with an error document.
  // Observe enforcement outside that frame, then confirm we can restart.
  const blocked = page.waitForEvent(
    'console',
    (message) =>
      message.text().includes("form-action 'none'") && message.text().includes('example.invalid'),
  )
  await app.getByRole('button', { name: 'Send remotely' }).click()
  await blocked
  await page.getByRole('button', { name: 'Restart' }).click()
  await expect(app.locator('output')).toHaveText('0')
  expect(requests).toEqual([])
})
