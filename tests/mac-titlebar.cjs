// Run after pnpm desktop:build with a disposable workspace and user profile.
const { _electron, expect } = require('@playwright/test')
const { mkdtempSync, mkdirSync, realpathSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const assert = require('node:assert/strict')

async function check() {
  if (process.platform !== 'darwin') return
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-titlebar-')))
  const workspace = join(root, 'checkout')
  mkdirSync(workspace)
  const app = await _electron.launch({
    args: [resolve('.'), '--user-data-dir=' + join(root, 'profile'), '--noerrdialogs'],
    env: {
      HOME: root,
      TMPDIR: root + '/',
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      CODEX_HOME: join(root, 'codex'),
      FACTORY_WORKSPACE: workspace,
      FACTORY_DB: join(root, 'state.sqlite'),
    },
  })
  try {
    const page = await app.firstWindow()
    const win = await app.browserWindow(page)
    const toggle = page.getByTitle('Toggle navigation labels')
    await expect(toggle).toBeVisible()
    await page.getByTitle('Team', { exact: true }).click()
    assert.deepEqual(await win.evaluate((w) => w.getWindowButtonPosition()), { x: 14, y: 14 })
    assert.equal(await page.evaluate(() => typeof window.factoryUpdate), 'undefined')
    for (const [name, width, expanded] of [
      ['expanded', 1260, true],
      ['compact', 1260, false],
      ['narrow', 800, false],
      ['restored', 1260, true],
    ]) {
      await win.evaluate((w, width) => w.setSize(width, 720), width)
      if (name === 'compact' || name === 'restored') await toggle.click()
      await expect(toggle).toHaveAttribute('aria-expanded', String(expanded))
      await page.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        await Promise.allSettled(
          document
            .querySelector('.shell-group')
            .getAnimations({ subtree: true })
            .filter((a) => a instanceof CSSTransition)
            .map((a) => a.finished),
        )
      })
      const layout = await page.evaluate(() => {
        const bar = document.querySelector('.topbar')
        return {
          height: bar.getBoundingClientRect().height,
          drag: getComputedStyle(bar).getPropertyValue('-webkit-app-region'),
          buttons: [...document.querySelectorAll('.rail .logo,.topbar button')]
            .filter((el) => el.getBoundingClientRect().width)
            .map((el) => {
              const b = el.getBoundingClientRect()
              return [
                el.title,
                b.x,
                b.y,
                b.right,
                getComputedStyle(el).getPropertyValue('-webkit-app-region'),
              ]
            }),
        }
      })
      console.log(name, JSON.stringify(layout))
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'mac-' + name + '.png') })
      assert.equal(layout.height, 42)
      assert.equal(layout.drag, 'drag')
      for (const [label, x, y, right, region] of layout.buttons) {
        assert.equal(region, 'no-drag', label)
        assert.ok(x >= 85 || y >= 40, label + ' overlaps native controls')
        assert.ok(right <= width, label + ' outside window')
      }
      await page.getByTitle('Search workspace').click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
  } finally {
    await app.close()
  }
}
check().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
