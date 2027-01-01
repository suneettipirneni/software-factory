import { test, expect } from '@playwright/test'
import { build } from 'esbuild'
import { productionRequest } from '../shared/production/contracts'

test('plain language start creates only the confirmed goal, preserving a changed folder and retiring stale approval', async ({
  page,
}) => {
  const bundle = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
 import {useState} from 'react'
 import {createRoot} from 'react-dom/client'
 import {ProjectWork} from './src/production/ProjectWork'
 import {ChatGoal,useChatGoal} from './src/team/ChatGoal'
 import {confirmedGoal} from './src/team/goalRequest'
 import {openLibrary} from './src/workspace/agentProfiles'
 const project='local/desk'
 const agents=openLibrary().filter(a=>a.kind==='Agents')
 const request={id:'q',created:1,author:'You',repo:project,channel:'general',body:'Can you make a booking page?'}
 const action='build a booking page'
 const answer={...request,parent:'q',author:'Ada',id:'a',created:2,body:'Want me to build a booking page?'}
 const yes={...request,id:'yes',created:3,body:'Go ahead'}
 const data={tickets:[],trials:[],history:[],skills:{'project-goals':'','empirical-research':'','design-principles':''},suggestedCheck:'node --test'}
 function Panel({mode}){
   const [id,setId]=useState('a')
   const offer={request,answer:{...answer,id},root:'q',history:[],action}
   const goal=useChatGoal(project,agents,offer)
   return <><button hidden id="switch" onClick={()=>setId('new')}>New offer</button>
    <ChatGoal goal={goal} typed="accept" retry={false} reply={()=>goal.start(confirmedGoal(offer,yes),()=>{throw Error('unexpected setup')})}/></>
 }
 function Screen(){
 const [mode,setMode]=useState('existing')
 const [actions,save]=useState([])
 const run=async action=>{if(action.type!=='read')save(s=>[...s,action]);return data}
 window.mode=mode
 return <ProjectWork.Provider value={{desk:{project,data,phase:'ready'},run}}>
 <button hidden id="empty" onClick={()=>setMode('empty')}>Empty</button>
 <button hidden id="changed" onClick={()=>setMode('changed')}>Changed</button>
 <Panel key={mode} mode={mode}/><output>{JSON.stringify(actions)}</output></ProjectWork.Provider>
 }
 createRoot(document.getElementById('root')).render(<Screen/>)
 `,
    },
    bundle: true,
    jsx: 'automatic',
    write: false,
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'api',
        setup(b) {
          b.onResolve({ filter: /board\/useBoard$/ }, () => ({
            path: 'board',
            namespace: 'fixture',
          }))
          b.onResolve({ filter: /workspace\/storage$/ }, () => ({
            path: 'storage',
            namespace: 'fixture',
          }))
          b.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
            contents:
              path === 'board'
                ? 'export const useBoard=()=>({board:{issues:[]}})'
                : `
 export async function request(name,body){
 if(name==='models')return [{id:'one',efforts:['medium']}]
 if(body.action==='inspect')return {phase:'missing',folder:'desk',empty:window.mode!=='existing'}
 if(body.action==='preview')return {phase:'preview',files:window.mode==='empty'?[]:['notes.txt'],folder:'desk',skipped:0,token:'reviewed'}
 if(body.token!=='reviewed')throw Error('Wrong approval')
 window.saves=(window.saves||0)+1
 if(window.delay)await new Promise(resolve=>window.finish=resolve)
 return {phase:'ready'}
 }`,
          }))
        },
      },
    ],
  })
  await page.route('https://factory.test/', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }),
  )
  page.on('pageerror', (error) => {
    throw error
  })
  const render = async () => {
    await page.goto('https://factory.test/')
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
  }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const trigger = (id: string) =>
    page.locator('#' + id).evaluate((el) => (el as HTMLElement).click())
  const result = page.locator('output')
  await render()
  await button('Review project files').click()
  await expect(page.getByLabel('Files in the starting snapshot')).toHaveText('notes.txt')
  await button('Cancel').click()
  await expect(result).toHaveText('[]')
  await button('Review project files').click()
  await button('Save and start').click()
  await expect(result).toContainText('intake')
  const actions = JSON.parse((await result.textContent())!)
  expect(actions).toHaveLength(1)
  expect(actions[0].models).toEqual(['one', 'one', 'one', 'one'])
  const input = { project: 'local/desk', revision: 0, action: actions[0] }
  expect(productionRequest.safeParse(input).success).toBe(true)
  for (const change of [
    { origin: undefined },
    { crew: undefined },
    { conversational: undefined },
    { independentSessions: undefined },
    { audit: true },
  ])
    expect(
      productionRequest.safeParse({ ...input, action: { ...input.action, ...change } }).success,
    ).toBe(false)
  await render()
  await trigger('empty')
  await button('Yes, go ahead').click()
  await expect(result).toContainText('intake')
  expect(await page.evaluate('window.saves')).toBe(1)
  await render()
  await trigger('changed')
  await button('Yes, go ahead').click()
  await expect(page.getByLabel('Files in the starting snapshot')).toHaveText('notes.txt')
  await expect(result).toHaveText('[]')
  expect(await page.evaluate('window.saves')).toBeUndefined()
  await page.evaluate('window.delay=true')
  await button('Save and start').click()
  await trigger('switch')
  await page.evaluate('window.finish()')
  await expect(button('Yes, go ahead')).toBeEnabled()
  await expect(result).toHaveText('[]')
})
