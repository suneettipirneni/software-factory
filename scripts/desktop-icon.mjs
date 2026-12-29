// Run with node scripts/desktop-icon.mjs after changing the workspace mark.
import { readFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const mark = await readFile('public/factory.svg', 'utf8')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } })
  await page.setContent(`<style>
    body { margin: 0; display: grid; height: 100vh; place-items: center }
    main {
      display: grid; place-items: center; width: 824px; height: 824px;
      border-radius: 188px;
      background: radial-gradient(ellipse at 55% -25%, #645885, transparent 66%),
        linear-gradient(135deg, #252536, #0f0e17 65%, #221c3a);
      box-shadow: inset 0 6px 9px #ecdcff66, inset 0 -6px 7px #05040d,
        0 13px 25px #100c2244;
    }
    svg { width: 592px; filter: drop-shadow(0 10px 0 #514193) drop-shadow(0 20px 18px #0007) }
  </style><main>${mark}</main>`)
  await page.screenshot({ path: 'desktop/icon.png', omitBackground: true })
} finally {
  await browser.close()
}
