import { test, expect } from '@playwright/test'
import { build } from 'esbuild'
import { readFileSync, readdirSync } from 'node:fs'

test('inline screenshot opens at native aspect ratio with one lazy request per image and returns focus', async ({
  page,
}) => {
  const source = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
    import {createRoot} from 'react-dom/client'
    import {ProjectWork} from './src/production/ProjectWork'
    import {WorkScreen} from './src/team/WorkScreen'
    const screen={run:'render',seq:1,width:320,height:800,candidate:1,actions:0,live:false,narrow:true,tester:'Uma'}
    createRoot(document.querySelector('main')).render(<ProjectWork.Provider value={{desk:{project:'project'}}}>
      <WorkScreen id="ticket" screens={[{...screen,viewed:{agent:'a'}},{...screen,run:'second'}]} caption="Delivery options expanded"/>
    </ProjectWork.Provider>)
  `,
    },
    bundle: true,
    jsx: 'automatic',
    write: false,
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  let reads = 0
  await page.setViewportSize({ width: 320, height: 720 })
  const image = process.env.FACTORY_TEST_JPEG
    ? readFileSync(process.env.FACTORY_TEST_JPEG).toString('base64')
    : null
  await page.route('**/*', (route) => {
    if (route.request().url().endsWith('/api/production/browser')) {
      reads++
      expect(route.request().postDataJSON()).toEqual({
        project: 'project',
        id: 'ticket',
        run: expect.stringMatching(/^(render|second)$/),
      })
      return route.fulfill({
        json: {
          candidate: 1,
          step: 0,
          steps: [{ index: 0, label: 'Screen', at: 1 }],
          actions: [],
          width: 320,
          height: 800,
          live: false,
          image:
            (image &&
            process.env.FACTORY_TEST_SECOND &&
            route.request().postDataJSON().run === 'second'
              ? readFileSync(process.env.FACTORY_TEST_SECOND).toString('base64')
              : image) || placeholder,
        },
      })
    }
    return route.fulfill({
      contentType: 'text/html',
      body: '<html class="dark"><meta name="factory-server"><body><main style="margin:900px 12px 24px"></main></body></html>',
    })
  })
  await page.goto('http://factory.invalid/#root=abababababababababababab')
  const placeholder = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 800
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  if (process.env.FACTORY_TEST_CSS) {
    const dir = process.env.FACTORY_TEST_CSS
    for (const file of readdirSync(dir).filter((n) => /^(shell|lightbox)-.*\.css$/i.test(n)))
      await page.addStyleTag({ path: dir + '/' + file })
  }
  await page.addScriptTag({ content: source.outputFiles[0].text })
  const open = page.getByRole('button', { name: /Enlarge screenshot from Uma/ })
  const group = page.getByRole('button', { name: 'Viewed 2 images' })
  await expect(open.first()).toBeDisabled()
  await group.evaluate((el) => (el as HTMLElement).click())
  expect(reads).toBe(0)
  await page.locator('main').evaluate((el) => (el.style.marginTop = '24px'))
  await expect(open.first()).toBeHidden()
  await group.click()
  await expect(open.first()).toBeEnabled()
  await expect(open.last()).toBeEnabled()
  await expect
    .poll(() =>
      open
        .first()
        .locator('img')
        .evaluate((el) => (el as HTMLImageElement).naturalWidth),
    )
    .toBe(320)
  if (process.env.FACTORY_TEST_CSS) await page.screenshot({ path: '/tmp/issue-photo-inline.png' })
  await open.first().focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('img')).toHaveAttribute('alt', 'Uma · Image 1 of 2')
  if (process.env.FACTORY_TEST_CSS) {
    await page.waitForTimeout(300)
    expect(
      await dialog.getByRole('heading').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1)
    await page.screenshot({ path: '/tmp/issue-photo-expanded.png' })
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
  await page.keyboard.press('ArrowRight')
  await expect(dialog.locator('img')).toHaveAttribute('alt', 'Uma · Image 2 of 2')
  await dialog
    .locator('.lightbox-stage')
    .dispatchEvent('touchstart', { touches: [{ identifier: 1, clientX: 30, clientY: 100 }] })
  await dialog
    .locator('.lightbox-stage')
    .dispatchEvent('touchend', {
      touches: [],
      changedTouches: [{ identifier: 1, clientX: 190, clientY: 100 }],
    })
  await expect(dialog.locator('img')).toHaveAttribute('alt', 'Uma · Image 1 of 2')
  await dialog.getByRole('button', { name: 'Zoom in' }).click()
  await expect(dialog.getByRole('button', { name: 'Fit image' })).toHaveText('125%')
  await expect(dialog.getByRole('button', { name: 'Fit image' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(open.first()).toBeFocused()
  expect(reads).toBe(2)
})
