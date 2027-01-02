import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { build } from 'esbuild'

// Run the actual discussion hook and controls without a server, account or clock races.
// The fixture can delay both admission to the runner and the final response.
test(
  'Team launch, guidance, handoff links, cancellation races and reload',
  { timeout: 60000 },
  async () => {
    const bundle = await build({
      stdin: {
        resolveDir: process.cwd(),
        loader: 'tsx',
        contents: `
      import { StrictMode, useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { ProjectWork } from './src/production/ProjectWork'
      import { legacyLibrary } from './src/workspace/agentProfiles'
      import { Teams } from './src/goals/Teams'
      import { hydrate,persist,flushWrites } from './src/workspace/storage'
      import {comparisonThreads} from './src/team/comparisonThreads'
      import { useInbox } from './src/team/Inbox'
      import { BoardProvider } from './src/board/useBoard'
      import { Team } from './src/team/Team'
      import { useTeam } from './src/team/useTeam'
      import { useLibrary } from './src/workspace/library'
      const steps=['lead','build','lead','review'].map((agent,i)=>({agent,brief:'',role:['Lead','Builder','Tester','Reviewer'][i]}))
      const team={id:'qa',name:'Quality',repo:'work',steps}
      const pipelines=[
        team,{...team,id:'foreign',name:'Other team',repo:'elsewhere'},
        {...team,id:'solo',name:'Solo',steps:steps.map(s=>({...s,agent:'lead'}))},
        {...team,id:'missing',name:'Missing',steps:steps.map(s=>s.agent==='review'?{...s,agent:'missing'}:s)}
      ]
      window.launches=[]
      function Fixture(){
        const [editing,editor]=useState(()=>!localStorage.getItem('test.tasks'))
        window.editor=editor
        const [repo,switchRepo]=useState('work')
        const [tasks,set]=useState(()=>JSON.parse(localStorage.getItem('test.tasks')||'[]'))
        window.snapshot=async()=>{localStorage.setItem('test.tasks',JSON.stringify(tasks));await flushWrites()}
        const library=useLibrary(repo,()=>{})
        const discussion=useTeam({tasks,create:async(input,live)=>{
          window.launches.push({...input,live})
          const id=1+Math.max(0,...tasks.map(task=>task.id))
          await new Promise(resolve=>{window.admit=resolve})
          const task={...input,id,source:'Codex',job:'job-'+id,following:true,base:0,entries:[]}
          set(previous=>[task,...previous])
          return task
        }})
        window.delta=()=>set(([task,...rest])=>[{...task,entries:[{kind:'assistant',streaming:true,text:'Partial reply in progress'}]},...rest])
        window.finish=()=>set(([task,...rest])=>[{...task,following:false,outcome:'completed',entries:[{kind:'assistant',text:'Answer '+task.id}]},...rest])
        window.switchRepo=switchRepo
        const [resolved,resolve]=useState(false)
        window.resolveFinding=()=>resolve(true)
        const finding={id:'agent-1',repo:'work',body:'Unstable preview',source:99,done:resolved,resolution:resolved?'Pinned the runtime':undefined,
          notice:{reporter:'Quinn',priority:'Normal',repo:'work',source:99,created:1}}
        const inbox=useInbox(repo,discussion.posts,tasks,[],[finding],comparisonThreads(discussion.posts,repo,undefined,[]))
        if(editing)return <Teams library={library} launch={()=>{}}/>
        return <Team inbox={inbox} control={{goals:[]}} key={repo} repo={repo} tasks={tasks} team={discussion} library={library}
          connection={{project:'work',cwd:'/tmp/work'}} show={task=>window.opened=task.id}/>
      }
      hydrate().then(()=>{
        if(!localStorage.getItem('test.tasks')){persist('pipelines',pipelines);persist('library',legacyLibrary())}
        createRoot(document.getElementById('root')).render(<StrictMode><ProjectWork.Provider value={{desk:{phase:'ready'},decisions:[],linkScope:repo=>repo}}><BoardProvider agents={[]} active={false} chat={true} openBoard={()=>{}} discuss={()=>{}}><Fixture/></BoardProvider></ProjectWork.Provider></StrictMode>)
      })
    `,
      },
      loader: { '.css': 'empty' },
      bundle: true,
      write: false,
      jsx: 'automatic',
      minify: true,
      define: { 'process.env.NODE_ENV': '"production"' },
    })
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(6500)
      page.setDefaultNavigationTimeout(15000)
      const state: Record<string, unknown> = {}
      const stops: string[] = []
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (url.pathname === '/')
          return route.fulfill({
            contentType: 'text/html',
            body: '<meta name="factory-server"><div id="root" style="height:900px"></div><script src="/fixture.js"></script>',
          })
        if (url.pathname === '/fixture.js')
          return route.fulfill({
            contentType: 'text/javascript',
            body: bundle.outputFiles[0].text,
          })
        if (url.pathname === '/api/info')
          return route.fulfill({ json: { rootPin: 'a'.repeat(24) } })
        if (url.pathname === '/api/state') {
          const { key, value } = route.request().postDataJSON()
          if (key) state[key] = value
          return route.fulfill({ json: key ? {} : state })
        }
        if (url.pathname === '/api/stop') {
          stops.push(route.request().postDataJSON().id)
          return route.fulfill({ json: {} })
        }
        return route.abort()
      })
      await page.goto('https://fixture.invalid/')
      const choose = async (label: string, value: string) => {
        await page.getByLabel(label, { exact: true }).click()
        await page.getByRole('option', { name: value, exact: true }).click()
      }
      const newTeam = page.getByRole('button', { name: 'New team' })
      const save = page.getByRole('button', { name: 'Save team' })
      const name = page.getByLabel('Team name')
      await expect(page.getByText('Other team', { exact: true })).toHaveCount(0)
      await newTeam.click()
      await expect(page.getByLabel('Team visibility')).toContainText('This project')
      await name.fill('Work only')
      await save.click()
      await page.getByTitle('Duplicate Work only').click()
      await name.fill('Public team')
      await choose('Team visibility', 'All projects')
      await save.click()
      await page.getByTitle('Remove Work only').click()
      await page.evaluate('window.switchRepo("elsewhere")')
      await expect(page.getByText('Other team', { exact: true })).toBeVisible()
      await expect(page.getByText('Work only', { exact: true })).toHaveCount(0)
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.getByText('Public team', { exact: true })).toBeVisible()
      await page.getByTitle('Remove Other team').click()
      await page.getByRole('button', { name: 'Remove team', exact: true }).click()
      await page.evaluate('window.switchRepo("work")')
      await expect(page.getByText('Work only', { exact: true })).toBeVisible()
      await page.evaluate('window.editor(false)')
      const channels = page.locator('.team-channels')
      await channels.getByRole('button', { name: /friction/ }).click()
      const finding = page.locator('.team-message').filter({ hasText: 'Unstable preview' })
      await expect(finding.locator('[data-work]')).toHaveText('Open')
      await expect(finding).toContainText('Normal')
      await page.evaluate('window.resolveFinding()')
      await expect(finding.locator('[data-work]')).toHaveText('Resolved')
      await expect(finding).toContainText('Pinned the runtime')
      await channels.getByRole('button', { name: /^general/ }).click()
      const message = page.getByLabel('Team message')
      const start = page.getByText('Start discussion', { exact: true })
      const launches = () =>
        page.evaluate('window.launches') as Promise<
          Array<{
            profile: string
            prompt: string
            live: boolean
            access: string
            handoff: { previous: number }
          }>
        >
      const newTopic = () => channels.getByRole('button', { name: /^general/ }).click()
      const setup = async (topic: string) => {
        // Starting inside the previous thread would continue that discussion.
        await newTopic()
        await message.fill(topic)
        await start.click()
        await choose('Discussion team', 'Quality')
      }
      const run = page.getByRole('button', { name: 'Start read-only discussion' })
      const stop = page.getByText('Stop discussion')
      await setup('Check launch')
      await expect(page.getByLabel('Turn limit')).toHaveText('Automatic')
      await choose('Discussion team', 'Solo')
      await expect(page.getByRole('alert')).toContainText('two different profiles')
      await expect(run).toBeDisabled()
      await choose('Discussion team', 'Missing')
      await expect(page.getByRole('alert')).toContainText('Reviewer')
      await expect(run).toBeDisabled()
      await choose('Discussion team', 'Quality')
      await choose('Turn limit', '2')
      await expect(page.getByText(/Only the first 2 of 3/)).toBeVisible()
      await expect(page.locator('[data-skipped=true]')).toContainText('Reviewer')
      await expect(page.getByText('Run 2 read-only turns')).toBeEnabled()
      assert.deepEqual(await launches(), [])
      await choose('Turn limit', '3')
      await page.getByText('Run 3 read-only turns').click()
      await message.fill('Unrelated local reply')
      await page.getByRole('button', { name: 'Post only', exact: true }).click()
      await expect(message).toHaveText('')
      await message.fill('Verify accessibility')
      await page.getByRole('button', { name: 'Guide Builder', exact: true }).click()
      for (let id = 1; id <= 3; id++) {
        await expect.poll(async () => (await launches()).length).toBe(id)
        await page.evaluate('window.admit()')
        await expect(page.locator('[data-presence-session="' + id + '"]')).toBeVisible()
        await expect(page.locator('[data-presence=typing]')).toHaveCount(0)
        if (id === 1) {
          await expect(page.locator('[data-presence=working]')).toBeVisible()
          await page.evaluate('window.delta()')
          await expect(page.locator('[data-presence=typing]')).toBeVisible()
          await message.fill('Keep draft through speaker change')
        }
        await page.evaluate('window.finish()')
        if (id === 1) {
          await expect(page.getByText('Turn changed. Draft kept.')).toBeVisible()
          await expect(message).toHaveText('Keep draft through speaker change')
          await expect(page.getByRole('button', { name: 'Guide Reviewer' })).toHaveCount(0)
          await page.getByRole('button', { name: 'Select Reviewer' }).click()
          await expect(page.getByRole('button', { name: 'Guide Reviewer' })).toBeEnabled()
          await message.fill('')
        }
      }
      await expect(page.getByText('Discussion finished after 3 turns.')).toBeVisible()
      const calls = await launches()
      assert.deepEqual(
        calls.map((r) => r.profile),
        ['Lead', 'Builder', 'Reviewer'],
      )
      assert.deepEqual(
        calls.map((r) => r.handoff.previous),
        [undefined, 1, 2],
      )
      assert.ok(calls.every((r) => r.live && r.access === 'read-only'))
      assert.match(calls[1].prompt, /Verify accessibility/)
      assert.match(calls[2].prompt, /Answer 1[\s\S]*Answer 2/)
      assert.doesNotMatch(calls[2].prompt, /Verify accessibility|Keep draft through speaker change/)
      assert.ok(calls.every((r) => !r.prompt.includes('Unrelated local reply')))
      await page.getByText('Open SF-2', { exact: true }).click()
      assert.equal(await page.evaluate('window.opened'), 2)
      for (const late of [true, false]) {
        await setup('Stop ' + late)
        await run.click()
        await expect.poll(async () => (await launches()).length).toBe(late ? 4 : 5)
        if (!late) {
          await page.evaluate('window.admit()')
          await expect(page.locator('[data-presence-session]')).toBeVisible()
          await channels.getByRole('button', { name: /^engineering/ }).click()
          await expect(page.locator('.team-banner[data-presence-session]')).toBeVisible()
          await expect(page.locator('[data-presence]')).toHaveCount(0)
          await newTopic()
          await page.evaluate('window.switchRepo("elsewhere")')
          await expect(start).toBeDisabled()
          await expect(stop).toHaveCount(0)
          await expect(page.getByText('Stop false', { exact: true })).toHaveCount(0)
          await expect(page.locator('[data-presence-session]')).toHaveCount(0)
          await page.evaluate('window.switchRepo("work")')
        }
        await stop.click()
        if (late) await page.evaluate('window.admit()')
        await expect.poll(() => stops.length).toBe(late ? 1 : 2)
        await page.evaluate('window.delta()')
        await expect(page.locator('[data-presence=typing]')).toHaveCount(0)
        await expect(page.locator('[data-live-reply]')).not.toContainText(
          'Partial reply in progress',
        )
        await page.evaluate('window.finish()')
        await expect(page.getByText('Discussion stopped.').last()).toBeVisible()
        assert.equal((await launches()).length, late ? 4 : 5)
      }
      assert.deepEqual(stops, ['job-4', 'job-5'])
      await setup('Reload in flight')
      await run.click()
      await expect.poll(async () => (await launches()).length).toBe(6)
      await page.evaluate('window.admit()')
      await expect(page.locator('[data-presence-session]')).toBeVisible()
      await page.evaluate('window.snapshot()')
      await page.reload()
      await expect(
        page.getByRole('paragraph').filter({ hasText: /^Reload in flight$/ }),
      ).toBeVisible()
      await expect(start).toBeDisabled()
      await expect(page.locator('[data-presence-session="6"]')).toBeVisible()
      await page.evaluate('window.finish()')
      await page.evaluate(
        'new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))',
      )
      assert.deepEqual(await launches(), [])
      await expect(page.getByText('Open SF-6', { exact: true })).toHaveCount(1)
      const recovered = page
        .locator('.team-message')
        .filter({ hasText: 'Reload in flight' })
        .filter({ hasText: 'Resume discussion' })
      await recovered.getByText('Resume discussion').click()
      await expect.poll(async () => (await launches()).length).toBe(1)
      assert.equal((await launches())[0].profile, 'Builder')
      assert.equal((await launches())[0].handoff.previous, 6)
      await page.evaluate('window.admit()')
      await expect(page.locator('[data-presence-session]')).toBeVisible()
      await stop.click()
      await page.evaluate('window.finish()')
      await expect(start).toBeEnabled()
      await newTopic()
      await message.fill('Pair after reload')
      await start.click()
      await choose('Turn limit', '2')
      await page.getByText('Run 2 read-only turns').click()
      for (let id = 2; id <= 3; id++) {
        await expect.poll(async () => (await launches()).length).toBe(id)
        await page.evaluate('window.admit()')
        await expect(page.locator('[data-presence-session="' + (id + 6) + '"]')).toBeVisible()
        await page.evaluate('window.finish()')
      }
      await expect(page.getByText('Discussion finished after 2 turns.')).toBeVisible()
      assert.deepEqual(
        (await launches()).map((r) => r.profile),
        ['Builder', 'Builder', 'Reviewer'],
      )
      await setup('Unconfirmed admission')
      await run.click()
      await expect.poll(async () => (await launches()).length).toBe(4)
      await page.evaluate('window.snapshot()')
      await page.reload()
      const uncertain = page.locator('.team-message').filter({ hasText: 'Unconfirmed admission' })
      await expect(uncertain.getByText('Retry discussion')).toBeEnabled()
      assert.deepEqual(await launches(), [])
      await uncertain.getByText('Dismiss').click()
      await expect(uncertain.getByText('Retry discussion')).toHaveCount(0)
      assert.deepEqual(await launches(), [])
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  },
)
