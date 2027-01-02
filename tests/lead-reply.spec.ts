import { test, expect } from '@playwright/test'
import { build } from 'esbuild'

test('a long-running goal still accepts keyboard answers when the next question arrives', async ({
  page,
}) => {
  const bundle = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client'
      import {useState} from 'react'
      import {LeadReply} from './src/production/Clarifications'
      import {ProjectWork} from './src/production/ProjectWork'
      function Screen(){
        const [calls,setCalls] = useState([])
        const [busy,setBusy] = useState(true)
        const [id,setId] = useState('goal')
        const [question,setQuestion] = useState('Which draft should I reopen?')
        const ticket={id,phase:'decision',error:question,clarifications:Array.from({length:12},(_,i)=>({question:'Requested changes',answer:String(i)}))}
        const run=async action=>{
          setCalls(v=>[...v,action])
          if (!calls.length) return undefined
          return {tickets:[{...ticket,clarifications:[...ticket.clarifications,action]}]}
        }
        return <ProjectWork.Provider value={{desk:{phase:busy?'writing':'ready'},run}}>
          <button onClick={()=>setBusy(false)}>Finish saving</button>
          <button onClick={()=>setId('other')}>Switch goal</button>
          <button onClick={()=>setQuestion('Which color?')}>Next question</button>
          <LeadReply ticket={ticket}/>
          <output>{JSON.stringify(calls)}</output>
        </ProjectWork.Provider>
      }
      createRoot(document.getElementById('root')).render(<Screen/>)
    `,
    },
    bundle: true,
    jsx: 'automatic',
    write: false,
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  await page.setContent('<div id="root"></div>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const button = page.getByRole('button', { name: 'Reply & resume' })
  await expect(button).toBeDisabled()
  await page.getByRole('button', { name: 'Finish saving' }).click()
  await expect(button).toBeEnabled()
  const input = page.getByRole('textbox', { name: 'Reply to Lead' })
  await input.fill('The latest one.')
  await input.press('Enter')
  await expect(page.locator('output')).toHaveText(
    JSON.stringify([
      {
        type: 'answer',
        id: 'goal',
        question: 'Which draft should I reopen?',
        answer: 'The latest one.',
      },
    ]),
  )

  await expect(input).toHaveValue('The latest one.')
  await page.getByRole('button', { name: 'Switch goal' }).click()
  await expect(input).toHaveValue('')
  await input.fill('Unsubmitted text')
  await page.getByRole('button', { name: 'Next question' }).click()
  await expect(input).toHaveValue('')
  await input.fill('Green')
  await input.press('Enter')
  await expect(page.locator('output')).toContainText(
    JSON.stringify({ type: 'answer', id: 'other', question: 'Which color?', answer: 'Green' }),
  )
})
