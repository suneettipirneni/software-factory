import { legacyLibrary } from '../src/workspace/agentProfiles'
import { expect, test } from '@playwright/test'

for (const width of [1440, 320]) {
  test('reply keeps focus, drafts and channel position at ' + width, async ({ page, baseURL }) => {
    const info = await page.request.post('/api/info', {
      headers: { Origin: new URL(baseURL!).origin, 'X-Factory': '1' },
      data: {},
    })
    expect(info.ok()).toBeTruthy()
    const { project: repo } = await info.json()
    const team = Array.from({ length: 16 }, (_, index) => ({
      repo,
      channel: 'general',
      id: String(index),
      author: 'Reviewer',
      body: 'Check the parser before release ' + index,
      created: index === 15 ? 1e18 : index + 1,
    }))
    const assignment = { ...team[0], id: 'assignment', parent: '0', assignment: true, task: 42 }
    const session = {
      id: 42,
      repo,
      source: 'Codex',
      agent: 'Codex',
      stage: 'Done',
      job: 'fixture',
      title: 'Parser review',
      branch: 'fixture',
      createdAt: 1,
      seconds: 0,
      entries: [{ kind: 'user', steeringId: 'receipt', text: 'Review the cache first' }],
    }
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await page.route('**/api/state', (route) =>
      route.fulfill({
        json: route.request().postDataJSON().key
          ? { revision: '1' }
          : { library: legacyLibrary(), team: [...team, assignment], tasks: [session] },
      }),
    )
    await page.goto('/')
    await page.getByTitle('Team', { exact: true }).click()
    const composer = page.getByLabel('Team message')
    await page.setViewportSize({ width, height: 800 })
    await expect(page.locator('.team-composer')).toBeVisible()
    await expect
      .poll(() => page.locator('.team-composer').evaluate((el) => el.clientHeight))
      .toBeLessThanOrEqual(122)
    const formatting = page.getByRole('button', { name: 'Formatting', exact: true })
    const strip = page.getByRole('toolbar', { name: 'Text formatting' })
    await expect(strip).toBeHidden()
    await expect(formatting).toHaveAttribute('aria-expanded', 'false')
    await formatting.press('Enter')
    await expect(strip).toBeVisible()
    await expect(strip.getByRole('button', { name: 'Bold' })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(strip.getByRole('button', { name: 'Italic' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(strip).toBeHidden()
    await expect(formatting).toBeFocused()
    await composer.fill('ship')
    await composer.selectText()
    await formatting.click()
    await expect(strip).toBeVisible()
    await expect
      .poll(() => page.locator('.team-write').evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBe(0)
    await page.getByRole('button', { name: 'Bold', exact: true }).click()
    await expect(composer).toHaveText('**ship**')
    await formatting.click()
    await expect(composer).toHaveText('**ship**')
    await composer.selectText()
    await page.getByLabel('Insert emoji').click()
    await page.getByRole('button', { name: 'Launch', exact: true }).click()
    await expect(composer).toHaveText('🚀')
    await expect(composer).toBeFocused()
    await composer.fill('')
    await composer.click()
    await composer.pressSequentially('@Rev')
    await expect(page.getByRole('option', { name: '@Reviewer' })).toBeVisible()
    await composer.press('Enter')
    await expect(composer.locator('[data-item=profile]')).toHaveText('@Reviewer')
    await composer.pressSequentially('#en')
    await page.getByRole('option', { name: '#engineering' }).click()
    await expect(composer.locator('[data-item=channel]')).toHaveText('#engineering')
    await composer.pressSequentially('@')
    await composer.press('Escape')
    await expect(page.getByRole('listbox', { name: 'Message suggestions' })).toHaveCount(0)
    await composer.fill('Channel draft')
    await composer.selectText()
    await composer.press('Control+b')
    await expect(composer.locator('[data-item=bold]')).toHaveText('**Channel draft**')
    await page.getByRole('button', { name: 'Preview message' }).click()
    await expect(page.getByRole('dialog', { name: 'Message preview' })).toHaveText('Channel draft')
    await page.keyboard.press('Escape')
    await composer.fill('Channel draft')
    await composer.selectText()
    await page.getByTitle('Message tools').click()
    // Menu focus may collapse the browser selection before the item is invoked.
    await page.evaluate(() => window.getSelection()?.removeAllRanges())
    await page.getByRole('menuitem', { name: /Inline code/ }).click()
    await expect(composer).toBeFocused()
    await expect(composer.locator('[data-item=code]')).toHaveText('`Channel draft`')
    await composer.press('Control+e')
    await expect(composer).toHaveText('Channel draft')
    await composer.press('End')
    await composer.press('Shift+Enter')
    await expect(composer).toHaveText(/^Channel draft\n{1,2}$/)
    await composer.press('Backspace')
    await expect(composer).toHaveText('Channel draft')
    await expect(page.getByText('Time unavailable')).toHaveCount(1)
    const row = page.locator('.team-message').filter({ hasText: 'before release 6' })
    const reply = row.getByRole('button', { name: 'Reply', exact: true })
    await reply.focus()
    const top = () => row.evaluate((el) => el.getBoundingClientRect().top)
    const before = await top()
    if (width === 320) {
      await row.getByLabel('More message actions').click()
      const actions = page.getByRole('dialog', { name: 'Message actions' })
      await actions.getByTitle('Acknowledge').click()
      await expect(actions.getByTitle('Acknowledge')).toHaveAttribute('aria-pressed', 'true')
      await page.keyboard.press('Escape')
      await expect(row.getByLabel('More message actions')).toBeFocused()
    } else {
      await expect(row.locator('.team-quick-actions')).toHaveCSS('opacity', '1')
      await row.getByTitle('Acknowledge').click()
    }
    await expect.poll(top).toBeCloseTo(before, 0)
    await reply.press('Enter')
    await expect(composer).toBeFocused()
    await expect(composer).toHaveText('')
    await composer.fill('Thread draft')
    const overview = page.getByRole('navigation', { name: 'Channel overview' })
    if (width === 1440) {
      await expect(overview).toBeVisible()
      if (process.env.FACTORY_EVIDENCE)
        await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/channel-split.png' })
      await overview.getByRole('button', { name: /before release 7$/ }).click()
      await expect(composer).toHaveText('')
      await composer.fill('Second thread')
      await overview.getByRole('button', { name: /before release 6$/ }).click()
      await expect(composer).toHaveText('Thread draft')
    } else await expect(overview).toBeHidden()
    await composer.press('Escape')
    await expect(reply).toBeFocused()
    await expect(composer).toHaveText('Channel draft')
    await expect.poll(top).toBeCloseTo(before, 0)
    await reply.press('Enter')
    await expect(composer).toHaveText('Thread draft')
    await expect(composer).toBeFocused()
    await expect(
      page.locator('.team-conversation').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).resolves.toBe(true)
    const details = page.getByRole('button', { name: 'Thread · #general, show details' })
    await details.click()
    await expect(page.getByRole('dialog', { name: 'Thread details' })).toContainText(
      'before release 6',
    )
    await page.keyboard.press('Escape')
    await expect(details).toBeFocused()
    await page.getByTitle('Back to channel').click()
    await expect(reply).toBeFocused()
    const receipt = page
      .locator('.team-message')
      .filter({ has: page.getByRole('paragraph').filter({ hasText: 'Review the cache first' }) })
    const respond = receipt.getByRole('button', { name: 'Reply', exact: true })
    await respond.click()
    await expect(composer).toBeFocused()
    await composer.fill('Thanks for checking')
    await composer.press('Enter')
    await expect(page.locator('.team-post')).toHaveText('Saved')
    await composer.press('Escape')
    await expect(respond).toBeFocused()
    await expect(respond).toBeInViewport()
    await expect(page.locator('.team-post')).toHaveText('Post')
    // An immediate interaction during channel remount owns the focus,
    // even if the return animation frame hasn't fired yet.
    await respond.click()
    await expect(composer).toBeFocused()
    await page.getByTitle('Back to channel').evaluate((button) => {
      const observer = new MutationObserver(() => {
        if (button.isConnected) return
        observer.disconnect()
        const input = document.querySelector<HTMLElement>('[aria-label="Team message"]')!
        input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
        input.focus()
      })
      observer.observe(document.body, { childList: true, subtree: true })
      if (!(button instanceof HTMLButtonElement)) throw Error('Missing channel button')
      button.click()
    })
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
    await expect(composer).toBeFocused()
    expect(errors).toEqual([])
  })
}

test.describe('touch composition', () => {
  test.use({ hasTouch: true, reducedMotion: 'no-preference' })
  test('rich suggestions post plain text once and preserve focus on a narrow screen', async ({
    page,
  }) => {
    const writes: string[] = []
    await page.route('**/api/state', (route) => {
      const { key, value } = route.request().postDataJSON()
      if (key === 'team') writes.push(value.at(-1).body)
      return route.fulfill({
        json: key ? { revision: '1' } : { library: legacyLibrary(), team: [], tasks: [] },
      })
    })
    await page.goto('/')
    await page.getByTitle('Team', { exact: true }).tap()
    await page.setViewportSize({ width: 320, height: 740 })
    const composer = page.getByLabel('Team message')
    await composer.tap()
    await composer.pressSequentially('@')
    const reviewer = page.getByRole('option', { name: '@Reviewer' })
    await expect(reviewer).toBeInViewport()
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/suggestions-320.png' })
    await reviewer.tap()
    await expect(composer).toBeFocused()
    await composer.pressSequentially('check #eng')
    await page.getByRole('option', { name: '#engineering' }).tap()
    await expect(composer.locator('[data-item]')).toHaveCount(2)
    await expect(composer).toHaveText('@Reviewer check #engineering')
    await expect(composer.locator('[data-item=profile]')).toHaveCSS(
      'background-image',
      /reviewer\.webp/,
    )
    await expect(composer.locator('[data-item=channel]')).toHaveCSS('padding-inline-start', '6px')
    expect(await composer.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/rich-draft-320.png' })
    expect(writes).toEqual([])
    await page.getByRole('button', { name: 'Post only', exact: true }).tap()
    await expect(composer).toHaveText('')
    expect(writes).toEqual(['@Reviewer check #engineering'])
  })
})
