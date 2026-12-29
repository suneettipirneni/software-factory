import { build } from 'esbuild'
import { chromium } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
const { outputFiles } = await build({
  entryPoints: ['scripts/portraits.ts'],
  bundle: true,
  write: false,
})
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  page.on('pageerror', console.error)
  await page.addScriptTag({ content: outputFiles[0].text })
  const output = await page.evaluate(() => window.output)
  for (const [name, bytes] of Object.entries(output))
    await writeFile('public/' + name + '.webp', Buffer.from(bytes, 'base64'))
} finally {
  await browser.close()
}
