import { expect, type Page } from '@playwright/test'
import { build } from 'esbuild'
import AxeBuilder from '@axe-core/playwright'
import { test } from './fixtures/workspace'

test.use({ legacyAgents: true })
const field = (page: Page) => page.getByLabel('Team message', { exact: true })
const inbox = (page: Page) => page.getByTitle('Team inbox')
const chat = (page: Page, name: string) =>
  page.getByTitle('Message ' + name, { exact: true }).click()
const popup = (page: Page) => page.getByRole('complementary', { name: 'Team notification' })
const capture = async (page: Page, name: string) => {
  if (process.env.FACTORY_EVIDENCE)
    await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/alerts-' + name + '.png' })
}

async function delayedReply(page: Page, direct = true) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/api/start',
    async (route) => {
      await gate
      await route.continue()
    },
    { times: 1 },
  )
  if (direct) await chat(page, 'Builder')
  await field(page).fill(
    direct ? 'Report a supporting finding and repeat as answer' : 'How should we test refunds?',
  )
  await field(page).press('Enter')
  try {
    await expect(field(page)).toHaveText('')
    await chat(page, 'Reviewer')
    await field(page).fill('Preserve this pending review')
  } finally {
    release()
  }
}
async function settings(page: Page) {
  await inbox(page).click()
  await page.getByTitle('Notification settings').click()
}
async function start(page: Page) {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
}
test('an off-screen answer gets one toast, jumps to its DM and preserves the next draft', async ({
  page,
}) => {
  await start(page)
  await delayedReply(page)
  const toast = popup(page)
  await expect(toast).toContainText('The discount exceeds the price.')
  await expect(toast).toHaveCount(1)
  await expect(field(page)).toBeFocused()
  await expect(
    page.getByRole('status').filter({ hasText: 'Open recent notifications' }),
  ).toContainText('Builder')
  await capture(page, 'toast')
  await toast.getByRole('button', { name: 'Open chat' }).click()
  await expect(toast).toHaveCount(0)
  await expect(page.locator('[data-chat-receipt^="discussion-"]')).toContainText(
    'The discount exceeds the price.',
  )
  await chat(page, 'Reviewer')
  await expect(field(page)).toHaveText('Preserve this pending review')
  await page.reload()
  await page.getByTitle('Team', { exact: true }).click()
  await expect(field(page)).toBeVisible()
  await page.keyboard.press('Alt+Shift+N')
  const history = page.getByRole('region', { name: 'Recent notifications' })
  await expect(history).toBeVisible()
  await expect(
    history.locator('.alert-line').filter({ hasText: 'The discount exceeds the price.' }),
  ).toHaveCount(1)
  await expect(
    history.locator('[data-unread="true"]').filter({ hasText: 'The discount exceeds the price.' }),
  ).toHaveCount(0)
  await expect(toast).toHaveCount(0)
  await capture(page, 'history')
  await page.keyboard.press('Escape')
  await expect(history).not.toBeVisible()
  await expect(toast).toHaveCount(0)
})
test('muting, privacy and pause survive reload, never acknowledge a message, and fit a phone', async ({
  page,
}) => {
  await start(page)
  await settings(page)
  await page.getByRole('switch', { name: 'Toast previews' }).click()
  await page.keyboard.press('Escape')
  await delayedReply(page)
  const toast = popup(page)
  await expect(toast).toBeVisible()
  await expect(toast).not.toContainText('discount')
  await expect(
    page.getByRole('status').filter({ hasText: 'Open recent notifications' }),
  ).not.toContainText('discount')
  await toast.getByRole('button', { name: 'Mute thread' }).click()
  await expect(toast).toHaveCount(0)
  await settings(page)
  await page.getByRole('button', { name: '30 min' }).click()
  await page.reload()
  await page.setViewportSize({ width: 360, height: 680 })
  await settings(page)
  await expect(page.getByRole('switch', { name: 'Toast previews' })).not.toBeChecked()
  await expect(page.getByText('Paused until', { exact: false })).toBeVisible()
  await expect(page.getByText('Muted threads')).toBeVisible()
  await expect(page.getByTitle('Team inbox')).toHaveAttribute('aria-description', /[1-9]\d* unread/)
  await capture(page, 'settings')
  const panel = page.locator('.team-inbox')
  expect(
    await panel.locator('.alert-settings').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  const results = await new AxeBuilder({ page })
    .include('.team-inbox')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(results.violations.map((v) => v.id)).toEqual([])
  await panel.getByRole('button', { name: 'Resume', exact: true }).click()
  await expect(panel).not.toContainText('Report a supporting finding')
  await panel.getByRole('button', { name: /Unmute · Builder/ }).click()
  await panel.getByTitle('Recent notifications').click()
  const row = panel.locator('.alert-line').filter({ hasText: 'The discount exceeds the price.' })
  await expect(row).toHaveAttribute('data-unread', 'true')
  await row.getByTitle('Mark read').click()
  await expect(row).toHaveAttribute('data-unread', 'false')
  await row.locator('.alert-open').click()
  await expect(page.locator('[data-chat-receipt^="discussion-"]')).toContainText(
    'The discount exceeds the price.',
  )
  await capture(page, 'direct')
})
test('an answer read in place stays in history without interrupting the conversation', async ({
  page,
}) => {
  await start(page)
  await chat(page, 'Builder')
  await field(page).fill('What did the failing test show?')
  await field(page).press('Enter')
  await expect(page.locator('[data-chat-receipt^="discussion-"]')).toContainText('Factory ready')
  await expect(inbox(page)).toHaveAttribute('aria-description', /0 unread/)
  await page.waitForTimeout(1100)
  await expect(popup(page)).toHaveCount(0)
  await inbox(page).click()
  await page.getByTitle('Recent notifications').click()
  await expect(page.locator('.alert-open').filter({ hasText: 'Factory ready' })).toHaveCount(1)
})

test('an adjacent public answer opens in its channel and leaves an unrelated DM draft intact', async ({
  page,
}) => {
  await start(page)
  await delayedReply(page, false)
  const toast = popup(page)
  await expect(toast).toContainText('#general')
  await expect(toast).toContainText('Factory ready')
  const open = toast.getByRole('button', { name: 'Open chat' })
  await open.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.team-location')).toContainText('#general')
  await expect(page.getByTitle('Back to channel')).toHaveCount(0)
  await expect(page.locator('.team-message').first()).toContainText('How should we test refunds?')
  await expect(page.locator('.team-message').last()).toContainText('Factory ready')
  await expect(toast).toHaveCount(0)
  await chat(page, 'Reviewer')
  await expect(field(page)).toHaveText('Preserve this pending review')
})

// Drive two independent arrivals through the real notification hook. The
// workspace Codex fixture serializes discussions and cannot force this race.
test('a blocker arriving during keyboard use waits without changing the action', async ({
  page,
}) => {
  const bundle = await build({
    stdin: {
      contents: `import {createRoot} from 'react-dom/client'
      import {useNotifications} from './src/notifications/useNotifications'
      import {NotificationToast} from './src/notifications/NotificationToast'
      const dm={id:'one',channel:'@mira',repo:'demo',created:1,author:'Mira',body:'Ready to test'}
      const issue={...dm,id:'two',channel:'general',author:'Kai'}
      const request={post:issue,failed:true,label:'Blocked',title:'Missing data',id:'issue'}
      function Inbox({stage}){
        const rows=stage ? [dm] : []
        const alerts=useNotifications({repo:'demo',rows,unread:rows,updates:rows,actions:[],
          relays:{echoes:new Set(),finalReplies:new Map()},following:new Map(),
          comparisons:{requests:stage===2?[request]:[]}},false,true)
        return <NotificationToast alerts={alerts} open={()=>{}} history={()=>{}}/>
      }
      const root=createRoot(document.querySelector('main'))
      window.arrive=stage=>root.render(<Inbox stage={stage}/>)
      window.arrive(0)`,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    jsx: 'automatic',
    bundle: true,
    write: false,
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  await page.setContent('<input aria-label="Draft"><main></main>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await expect(page.getByRole('status')).toBeAttached()
  await page.evaluate('window.arrive(1)')
  const draft = page.getByLabel('Draft')
  await draft.focus()
  const action = popup(page).getByRole('button', { name: 'Open chat' })
  await action.focus()
  await page.evaluate('window.arrive(2)')
  await expect(popup(page)).toContainText('+1 more')
  await expect(action).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(draft).toBeFocused()
  await expect(popup(page)).toContainText('Missing data')
})
