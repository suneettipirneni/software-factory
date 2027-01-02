import { ReviewRenders } from '../server/production/reviewRenders.ts'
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
    // Cold startup and the first lazy route share CPU with parallel CI suites.
    // Wait for this click once. Retrying it could hide a duplicate navigation.
    await page.getByTitle('Goals', { exact: true }).click({ timeout: 15_000 })
    await button('Decline').click()
    const dialog = page.getByRole('alertdialog')
    assert.match(await dialog.innerText(), /Stock specialist/)
    assert.match(await dialog.innerText(), /Inventory/)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Decline')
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

test('the actual Factory bundle opens for QA and product review with fresh browser state and separate evidence', async () => {
  const stop = new AbortController()
  const renders = new ReviewRenders()
  const source = candidateBrowser(
    realpathSync(process.cwd()),
    0,
    [1],
    stop.signal,
    () => {},
    (candidate, files) => renders.retain(2, candidate, 'patch', files),
  )!
  try {
    await source.call({ action: 'read', text: 'desktop' })
  } finally {
    source.release()
  }
  renders.retainOriginal(2, await captureBundle(realpathSync(process.cwd()), ''))
  const sessions = new Set<string>()
  for (const adversary of [false, true]) {
    const review = renders.forReview(
      2,
      [{ candidate: 1, patch: 'patch' }],
      stop.signal,
      (slot, run, candidate, frame) => {
        assert.equal(candidate, 1)
        assert.equal(slot, adversary ? 5 : 4)
        if (frame) sessions.add(run)
      },
      adversary,
    )!
    assert.match(review.missing(1)!, /1440 and 320/)
    const browser = review.open()
    try {
      const original = await browser.call({ action: 'read', text: 'Original desktop' })
      assert.ok(original.some((item) => item.type === 'inputImage'))
      await browser.call({ action: 'press', text: 'Tab' })
      assert.match(review.missing(1)!, /1440 and 320/)
      for (const width of ['desktop', 'narrow']) {
        const view = await browser.call({ action: 'read', text: 'B ' + width })
        assert.ok(view.some((row) => row.type === 'inputImage'))
        assert.ok(review.missing(1))
        await browser.call({ action: 'hover', x: 30, y: 40 })
        assert.ok(review.missing(1))
        await browser.call({ action: 'press', text: 'Tab' })
        if (width === 'desktop') assert.match(review.missing(1)!, /at 320px/)
      }
      assert.equal(review.missing(1), undefined)
      assert.ok(review.missing(0))
    } finally {
      browser.release()
    }
  }
  assert.equal(sessions.size, 4)
})

test('goal admission uses real SQLite and pause with no worker, including lost acknowledgments', async () => {
  const files = await captureBundle(realpathSync(process.cwd()), '')
  const browser = await launch(true)
  try {
    for (const mode of ['goals', 'disconnect'] as const) {
      const workspace = bundleWorkspace(files, mode)!
      const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
      try {
        await mountBundle(
          page,
          'https://qa.invalid/',
          files,
          () => {},
          () => void page.close(),
          workspace,
        )
        const btn = (name: string) => page.getByRole('button', { name, exact: true })
        await page.getByTitle('Goals', { exact: true }).click({ timeout: 15000 })
        await btn('New goal').click()
        await btn('Delivery options').click()
        await page.getByRole('button', { name: 'Use standard delivery' }).click()
        await page.getByLabel('Goal title').fill('Launch check')
        await page.getByLabel('Desired result', { exact: true }).fill('Count units')
        await page.getByLabel('Success criteria', { exact: true }).fill('Total is 12')
        const request = page.waitForRequest(
          (r) => r.url().endsWith('/api/goals') && r.postDataJSON()?.action === 'start',
        )
        await btn('Start goal').dblclick()
        const start = await request
        assert.equal((await start.response())?.status(), mode === 'disconnect' ? undefined : 200)
        if (mode === 'disconnect') {
          await page.reload()
          await page.getByTitle('Goals', { exact: true }).click({ timeout: 15000 })
        }
        await btn('Pause after turn').click()
        await btn('Pause after turn').waitFor({ state: 'hidden' })
        const result = await page.evaluate(
          async ({ headers, body }) => {
            const res = await fetch('/api/goals', { method: 'POST', headers, body })
            return res.json()
          },
          {
            headers: {
              'x-factory-root': start.headers()['x-factory-root'],
              'content-type': 'application/json',
            },
            body: start.postData()!,
          },
        )
        assert.equal(result.length, 1)
        assert.equal(result[0].title, 'Launch check')
        assert.equal(result[0].status, 'paused')
        assert.deepEqual(result[0].steps, [])
      } finally {
        await page.close()
        workspace.close()
      }
    }
  } finally {
    await browser.close()
  }
})
