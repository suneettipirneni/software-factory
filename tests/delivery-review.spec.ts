import { test, expect } from '@playwright/test'
import { build } from 'esbuild'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Mount the real review, draft reducer and both sandbox layers. No desktop,
// no real approval, and no network calls are needed to exercise the dialog.
test('the reviewed version and one change draft follow the person through preview and back', async ({
  page,
}, info) => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
    import {createRoot} from 'react-dom/client'
    import {useState,useReducer} from 'react'
    import {SignOff} from './src/production/SignOff'
    import {ProjectWork} from './src/production/ProjectWork'
    import {changeDrafts} from './src/production/changeDrafts'
    function Screen(){
     const [commit,replace]=useState('ab123456')
     const [action,send]=useState()
     const [available,show]=useState(true)
     const [requests,updateRequest]=useReducer(changeDrafts,new Map())
     const ticket={id:'one',title:'Reserve a seat for a library workshop',phase:'queued',
      result:{winner:0,evidence:[]},approval:{commit,branch:'refs/heads/main'},
      crew:{quality:{name:'Priya'}},productReviewRequired:true,
      acceptance:{candidate:0,ready:true,summary:'Visitors can reserve a seat. A full workshop now offers a waiting list.'},
      productReview:{mode:'inspection',verdict:'passed',candidate:0,summary:'No extra seats can be booked.'},
      preview:'<style>body{font:16px system-ui;color:#132a31;padding:5%;background:#fffdf7}button{font:inherit;padding:.6em 1em;color:white;background:#1d594b;border:none}</style><p>West Library</p><h1>Introduction to printmaking</h1><p>Saturday, 10 am · Studio 2</p><button onclick="this.textContent=&quot;Seat reserved&quot;">Reserve a seat</button>'}
     if(!available)delete ticket.preview
     return <ProjectWork.Provider value={{desk:{project:'local/desk',phase:'ready',data:{tickets:[ticket],trials:[],landing:{queue:[{},{}]}}},requests,updateRequest,run:async a=>{send(a);return false}}}>
      <main style={{maxWidth:680,padding:16,margin:'auto'}}><SignOff ticket={ticket}/></main>
      <button hidden id="replace" onClick={()=>replace('ff987654')}>Replace</button>
      <button hidden id="toggle" onClick={()=>show(v=>!v)}>Toggle preview</button>
      <output hidden>{JSON.stringify(action)}</output>
     </ProjectWork.Provider>
    }
    createRoot(document.getElementById('root')).render(<Screen/>)
   `,
    },
    plugins: [
      {
        name: 'board',
        setup(b) {
          b.onResolve({ filter: /board\/useBoard$/ }, () => ({
            path: 'board',
            namespace: 'fixture',
          }))
          b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
            contents: 'export const useBoard=()=>({board:{issues:[]}})',
          }))
        },
      },
    ],
    bundle: true,
    jsx: 'automatic',
    write: false,
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.setContent('<html class="dark"><body><div id="root"></div></body></html>')
  const dir = process.env.FACTORY_TEST_ASSETS
  if (dir) {
    for (const file of readdirSync(dir).filter((n) => /^index-.*\.css$/.test(n)))
      await page.addStyleTag({ content: readFileSync(join(dir, file), 'utf8') })
  }
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const draft = page.getByRole('textbox')
  const dialog = page.getByRole('dialog')
  await expect(button('Approve & merge')).toBeEnabled()
  await button('Preview app').click()
  const app = page
    .frameLocator('iframe[title="Isolated app preview"]')
    .frameLocator('iframe[title="App content"]')
  await app.getByRole('button').click()
  await button('Phone width').click()
  await expect(app.getByRole('button')).toHaveText('Seat reserved')
  await expect(button('Approve & merge')).toHaveCount(1)
  await button('Request changes').click()
  await expect(draft).toBeFocused()
  const message = 'Can we show the number of open seats?'
  await draft.fill(message)
  await page.screenshot({ path: info.outputPath('review.png') })
  await page.setViewportSize({ width: 320, height: 700 })
  if (dir)
    expect(
      await dialog.evaluate(
        (d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().width <= 320,
      ),
    ).toBe(true)
  await page.screenshot({ path: info.outputPath('review-small.png') })
  await button('Send changes').click()
  await expect(page.locator('output')).toContainText('"commit":"ab123456"')
  await expect(draft).toHaveValue(message)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(draft).toHaveValue(message)
  await button('Preview app').click()
  await expect(dialog).toBeVisible()
  const toggle = () => page.locator('#toggle').evaluate((e) => (e as HTMLElement).click())
  await toggle()
  await expect(dialog).toHaveCount(0)
  await expect(draft).toHaveValue(message)
  await toggle()
  await expect(draft).toHaveValue(message)
  await page.locator('#replace').evaluate((e) => (e as HTMLElement).click())
  await expect(button('Send changes')).toBeDisabled()
  await expect(draft).toHaveValue(message)
  await button('Back').click()
  await button('Approve & merge').click()
  await expect(page.locator('output')).toHaveText(
    '{"type":"approve","id":"one","commit":"ff987654"}',
  )
})
