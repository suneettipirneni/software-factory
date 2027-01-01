import assert from 'node:assert/strict'
import { test } from 'node:test'
import { realpathSync } from 'node:fs'
import { candidateBrowser } from '../server/production/candidateBrowser.ts'
import { bundleWorkspace, captureBundle, mountBundle } from '../server/production/qaBundle.ts'
import { launch } from '../server/browser.ts'

// Run after vite build. Render the actual Factory bundle without starting a service.
test('a Factory comparison can exercise goal drafts without authorizing a job', async () => {
  const files = await captureBundle(realpathSync(process.cwd()), '')
  const browser = await launch(true)
  try {
    const context = await browser.newContext({
      offline: true,
      serviceWorkers: 'block',
      viewport: { width: 1440, height: 800 },
    })
    await context.route('**/*', (route) => route.abort())
    const page = await context.newPage()
    const mount = await mountBundle(
      page,
      'https://qa.invalid/',
      files,
      () => {},
      () => {
        void page.close()
      },
    )
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.getByTitle('Goals', { exact: true }).click()
    await button('New goal').click()
    await button('Delivery options').click()
    await page.getByRole('button', { name: 'Use standard delivery' }).click()
    await page.getByLabel('Goal title').fill('Check fees')
    await button('Save draft').click()
    await button('Goal drafts').click()
    await page.setViewportSize({ width: 320, height: 800 })
    await button('Discard Check fees').click()
    await button('Keep draft').click()
    await button('Edit Check fees').click()
    assert.equal(await page.getByLabel('Goal title').inputValue(), 'Check fees')
    assert.equal(await button('Start goal').isDisabled(), true)
    mount.validate()
  } finally {
    await browser.close()
  }
})

test('project skill decisions survive a reload inside a preview and cannot start work', async () => {
  const files = await captureBundle(realpathSync(process.cwd()), '')
  const browser = await launch(true)
  try {
    const context = await browser.newContext({
      offline: true,
      serviceWorkers: 'block',
      viewport: { width: 1440, height: 800 },
    })
    const page = await context.newPage()
    page.setDefaultTimeout(5500)
    const mount = await mountBundle(
      page,
      'https://qa.invalid/',
      files,
      () => {},
      () => {
        void page.close()
      },
    )
    const skills = async () => {
      await page.getByTitle('Views', { exact: true }).click()
      await page.getByRole('menuitem', { name: 'Knowledge' }).click()
      await page.getByRole('button', { name: 'Project skills', exact: true }).first().click()
    }
    await skills()
    const fields = page.locator('.skill-editor textarea')
    for (let i = 0; i < 3; i++)
      await fields.nth(i).fill('Check keyboard focus for project decision ' + i)
    await page.getByRole('button', { name: 'Save skills', exact: true }).click()
    await page.locator('.skill-editor').getByText('Configured', { exact: true }).waitFor()
    await page.reload()
    await skills()
    await page.locator('.skill-editor').getByText('Configured', { exact: true }).waitFor()
    const statuses = await page.evaluate(async () => {
      const send = (body: object, root = '') =>
        fetch('/api/production', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Factory-Root': root },
          body: JSON.stringify(body),
        })
      const { rootPin, project } = await (
        await fetch('/api/info', { method: 'POST', body: '{}' })
      ).json()
      const snapshot = await (await send({ project, action: { type: 'read' } }, rootPin)).json()
      const stale = await send(
        { project, revision: 0, action: { type: 'skills', skills: snapshot.skills } },
        rootPin,
      )
      const blocked = await send({ project, revision: 1, action: { type: 'prepare' } }, rootPin)
      return [snapshot.revision, stale.status, blocked.status]
    })
    assert.deepEqual(statuses, [1, 409, 403])
    mount.validate()
  } finally {
    await browser.close()
  }
})

test('switching Factory desks keeps one preview and does not count as verification', async () => {
  const frames: { desk?: number; actions?: number; run: string }[] = []
  const session = candidateBrowser(
    realpathSync(process.cwd()),
    0,
    [0, 1],
    new AbortController().signal,
    (_slot, run, _candidate, frame) => {
      if (frame) frames.push({ desk: frame.desk, actions: frame.actionCount, run })
    },
  )!
  try {
    for (const width of ['desktop', 'narrow']) {
      const prior = frames.at(-1)?.run
      for (const [target, desk] of [
        [width, 1],
        ['desk 2', 2],
        ['desk 1', 1],
      ] as const) {
        await session.call({ action: 'read', text: target })
        const frame = frames.at(-1)!
        assert.equal(frame.desk, desk)
        assert.equal(frame.actions, 0)
        assert.notEqual(frame.run, prior)
        if (target !== width) assert.equal(frame.run, frames.at(-2)?.run)
      }
    }
  } finally {
    session.release()
  }
})

for (const width of [320, 1440])
  test(
    'a peer discard refreshes an open draft list at ' + width + ' without reopening the first page',
    async () => {
      const files = await captureBundle(realpathSync(process.cwd()), '')
      const browser = await launch(true)
      const workspace = bundleWorkspace(files)!
      try {
        const context = await browser.newContext({
          offline: true,
          serviceWorkers: 'block',
          viewport: { width, height: 800 },
        })
        await context.route('**/*', (route) => route.abort())
        async function desk() {
          const page = await context.newPage()
          await mountBundle(
            page,
            'https://qa.invalid/',
            files,
            () => {},
            () => void page.close(),
            workspace,
          )
          const button = (name: string) => page.getByRole('button', { name, exact: true })
          if (width === 320) {
            await button('Open navigation').click()
            await page.getByText('Goals', { exact: true }).filter({ visible: true }).first().click()
          } else await page.getByTitle('Goals', { exact: true }).click()
          return { button, page }
        }
        const first = await desk()
        await first.button('New goal').click()
        await first.page.getByLabel('Goal title').fill('Inventory')
        await first.button('Save draft').click()
        await first.button('Goal drafts').click()
        await first.button('Discard Inventory').focus()
        const second = await desk()
        await second.button('Goal drafts').click()
        await second.button('Discard Inventory').click()
        await second.button('Discard draft').click()
        await first.button('Discard Inventory').waitFor({ state: 'detached' })
        assert.equal(await first.page.getByRole('dialog').isVisible(), true)
        assert.equal(await first.page.getByRole('button', { name: 'Edit Inventory' }).count(), 0)
      } finally {
        await browser.close()
        workspace.close()
      }
    },
  )
