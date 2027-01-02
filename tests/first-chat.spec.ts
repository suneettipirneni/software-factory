import { test, expect } from '@playwright/test'
import { build } from 'esbuild'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

test('first chat keeps the idea through sign-in and never replaces an existing draft', async ({
  page,
}) => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
import {createRoot} from 'react-dom/client'
import {useState,useReducer} from 'react'
import {FirstChat,ChatConnection} from './src/team/FirstChat'
import {profileState} from './src/workspace/profileState'
function App(){
const [posted,post]=useState(false)
const [draft,insert]=useState('')
const [connected,connect]=useState(true)
const [state,send]=useReducer(profileState,{phase:'signed-out',attempt:1,id:'a'.repeat(24)})
const [missing,missingChanged]=useState(false)
const setup={profile:{state,send},runner:{retry:()=>missingChanged(false),info:{project:'Lessons',runnerStatus:missing?{phase:'unavailable',reason:'Codex CLI not found.'}:{phase:'ready'}}},returnToProject:()=>connect(true)}
return <><button hidden id="missing" onClick={()=>missingChanged(true)}/> {posted?<ChatConnection setup={setup} connected={!missing} repo="Lessons"/>:<div className="team-welcome"><FirstChat channel="general" repo={connected?'Lessons':'Filter'} connected={connected&&!missing} setup={setup} draft={draft} insert={insert}/></div>}
<button hidden id="post" onClick={()=>post(true)}>Post</button>
<button hidden id="retry" onClick={()=>send({type:'result',attempt:state.attempt,profile:{phase:'signed-out',id:'a'.repeat(24)}})}>Retry</button>
<button hidden id="miss" onClick={()=>send({type:'result',attempt:state.attempt,profile:null})}>Miss</button>
<textarea aria-label="Draft" value={draft} onChange={e=>insert(e.target.value)}/>
<button hidden id="finish" onClick={()=>send({type:'result',attempt:state.attempt,profile:{phase:'signed-in',id:state.id}})}>Finish</button>
<button hidden id="filter" onClick={()=>{post(false);connect(false)}}>Filter</button></>
}
createRoot(document.querySelector('main')).render(<App/>)
`,
    },
    jsx: 'automatic',
    bundle: true,
    write: false,
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  await page.setContent(
    '<html class="dark"><body><main class="team-page" style="display:block"></main></body></html>',
  )
  for (const file of readdirSync('dist/assets').filter((f) => f.endsWith('.css')))
    await page.addStyleTag({ path: join('dist/assets', file) })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(button('Help me plan')).toBeVisible()
  for (const width of [850, 320]) {
    await page.setViewportSize({ width, height: 650 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    if (process.env.FACTORY_EVIDENCE)
      await page
        .locator('.team-welcome')
        .screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'first-chat-' + width + '.png') })
  }
  const download = page.getByRole('link', { name: 'Get the desktop app' })
  await page.locator('#missing').evaluate((el: HTMLElement) => el.click())
  await expect(download).toHaveAttribute('href', 'https://learn.chatgpt.com/docs/app')
  await expect(button('Sign in with Codex')).toHaveCount(0)
  await button('Check again').click()
  await button('Help me plan').press('Enter')
  const draft = page.getByLabel('Draft')
  await expect(draft).toHaveValue(/one question at a time/)
  await draft.fill('I need to manage piano lessons')
  await expect(button('Help me plan')).toHaveCount(0)
  await button('Sign in with Codex').click()
  await expect(button('Cancel sign-in')).toBeVisible()
  await button('Cancel sign-in').click()
  await page.locator('#post').evaluate((el: HTMLElement) => el.click())
  await page.locator('#miss').evaluate((el: HTMLElement) => el.click())
  await expect(page.getByRole('status')).toContainText('couldn’t check')
  await button('Check again').click()
  await page.locator('#retry').evaluate((el: HTMLElement) => el.click())
  await button('Sign in with Codex').click()
  await page.locator('#missing').evaluate((el: HTMLElement) => el.click())
  await expect(download).toBeVisible()
  await button('Check again').click()
  await expect(download).toHaveCount(0)
  await expect(draft).toHaveValue('I need to manage piano lessons')
  await page.locator('#miss').evaluate((el: HTMLElement) => el.click())
  await expect(page.getByRole('status')).toContainText('didn’t finish')
  await button('Sign in with Codex').click()
  await page.locator('#finish').evaluate((el: HTMLElement) => el.click())
  await expect(page.getByLabel('Connect your team')).toHaveCount(0)
  await expect(draft).toHaveValue('I need to manage piano lessons')
  await page.locator('#filter').evaluate((el: HTMLElement) => el.click())
  await button('Go to project chat').click()
  await expect(page.getByText('What should we build?')).toBeVisible()
})
