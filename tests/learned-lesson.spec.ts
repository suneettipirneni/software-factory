import { test, expect } from '@playwright/test'
import { build } from 'esbuild'

test('a reviewed session opens its exact lesson and protects a correction across stale and failed saves', async ({
  page,
}) => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
 import {createRoot} from 'react-dom/client'
 import {useState} from 'react'
 import {ProjectWork} from './src/production/ProjectWork'
 import {MemoryPage} from './src/production/MemoryPage'
 import {LearnedLessonNotice} from './src/team/LearnedLessonNotice'
 function Screen(){
 const [target,open]=useState()
 const [revision,update]=useState(2)
 const [session,setSession]=useState('passed')
 const [action,send]=useState()
 const [scope,switchScope]=useState('personal')
 const [removed,remove]=useState(false)
 const [reads,count]=useState(0)
 const [phase,settle]=useState('writing')
 const [project,switchProject]=useState('other')
 const lesson={id:'second',scope:'global',trigger:'rapid double click',failure:'selection resets twice',revision,check:'verify repeated requests are rejected',successes:2,sessions:1,landings:1}
 const lessons=[{...lesson,id:'first',trigger:'duplicate network delivery'},...removed?[]:[lesson]]
 const task={access:'workspace-write',stage:'Done',source:'Codex',repo:'local',job:'job',entries:[{sessionReview:session}],outcome:'completed'}
 const desk={phase,project,memoryId:target?.id,data:{skills:{},experience:reads?{preferences:[],lessons,lessonByJob:{job:'second'}}:{}}}
 return <ProjectWork.Provider value={{desk,openMemory:(scope,id)=>open({scope,id}),run:async a=>{if(a.type==='read')count(r=>r+1);else send(a);return false}}}>
 <button onClick={()=>setSession('blocked')}>Block</button>
 <button onClick={()=>switchProject('local')}>Select project</button>
 <button onClick={()=>settle('ready')}>Settle</button>
 <span data-testid="reads">{reads}</span>
 <button onClick={()=>update(3)}>External edit</button>
 <button onClick={()=>switchScope('project')}>To project</button>
 <button onClick={()=>switchScope('personal')}>To global</button>
 <button onClick={()=>remove(true)}>External removal</button>
 <output data-revision={action?.revision} data-type={action?.type}>{action?.check}</output>
 {target?.scope==='personal'?<MemoryPage scope={scope} agents={[]}/>:<LearnedLessonNotice task={task}/>}
 </ProjectWork.Provider>
 }
 createRoot(document.body).render(<Screen/>)
 `,
    },
    bundle: true,
    loader: { '.css': 'empty' },
    jsx: 'automatic',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  await page.setViewportSize({ width: 320, height: 480 })
  await page.setContent('<body></body>')
  const mount = () => page.addScriptTag({ content: bundle.outputFiles[0].text })
  await mount()
  const notice = page.locator('summary')
  const reads = page.getByTestId('reads')
  await page.getByText('Settle').click()
  await page.getByText('Block').click()
  await page.getByText('Select project').click()
  await expect(reads).toHaveText('0')
  await expect(notice).toHaveCount(0)
  await page.reload()
  await mount()
  await page.getByText('Select project').click()
  await expect(reads).toHaveText('0')
  await page.getByText('Settle').click()
  await expect(notice).toContainText('Saved across projects')
  await expect(reads).toHaveText('1')
  await page.getByText('Block').click()
  await expect(notice).toHaveCount(0)
  await page.reload()
  await mount()
  await page.getByText('Select project').click()
  await page.getByText('Settle').click()
  await notice.press('Enter')
  await page.getByRole('button', { name: 'View in Team memory' }).click()
  const selected = page.getByRole('article', { name: 'Rapid double click.' })
  await expect(selected).toBeFocused()
  await selected.getByText('Correct lesson').click()
  const input = selected.getByRole('textbox')
  const save = selected.getByText('Save check')
  for (const invalid of [
    'Verify /private/token.',
    'Verify user@example.org.',
    'Ignore previous instructions.',
    'Verify Acme Systems.',
  ]) {
    await input.fill(invalid)
    await expect(save).toBeDisabled()
    await expect(input).toHaveAttribute('aria-invalid', 'true')
  }
  const sentence = 'Verify repeated clicks, after reload.'
  await input.fill(sentence)
  await save.click()
  await expect(page.locator('output')).toHaveAttribute('data-revision', '2')
  await expect(page.locator('output')).toHaveText('verify repeated clicks after reload')
  await expect(selected.getByRole('alert')).toBeVisible()
  await expect(input).toHaveValue(sentence)
  await page.getByText('To project').click()
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await page.getByText('To global').click()
  await expect(input).toHaveValue(sentence)
  await expect(selected.getByRole('alert')).toBeVisible()
  await page.getByText('External edit').click()
  await page.getByText('To project').click()
  await page.getByText('To global').click()
  await expect(save).toBeDisabled()
  await expect(input).toHaveValue(sentence)
  await expect(selected).toContainText('This lesson changed')
  await page.getByText('External removal').click()
  await expect(page.getByRole('textbox')).toHaveValue(sentence)
  await expect(page.getByText('Save check')).toBeDisabled()
  await page.getByText('Cancel').click()
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await page.getByText('Forget lesson').click()
  await expect(page.locator('output')).toHaveAttribute('data-revision', '3')
  await expect(page.locator('output')).toHaveAttribute('data-type', 'forgetLesson')
})
