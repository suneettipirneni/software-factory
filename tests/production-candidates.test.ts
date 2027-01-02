import { testedChanges } from '../server/production/acceptance.ts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { join } from 'node:path'
import { workConversation } from '../server/production/activity.ts'
import type { Ticket } from '../shared/production/contracts.ts'
import { candidateTransition } from '../shared/production/candidates.ts'
import {
  CandidateError,
  runCandidates,
  withSnapshot,
  type CandidateOptions,
} from '../server/production/candidates.ts'

// Stand-in app-server. The suite itself executes in each real trial directory.
const fixture = String.raw`#!/usr/bin/env node
const {createInterface}=require('node:readline')
const {readFileSync,writeFileSync,existsSync}=require('node:fs')
const {spawnSync}=require('node:child_process')
const send=object=>console.log(JSON.stringify(object))
const emit=item=>send({method:'item/completed',params:{item:{id:crypto.randomUUID(),...item}}})
let access
createInterface({input:process.stdin}).on('line',line=>{
 const {method,id,params}=JSON.parse(line)
 if(method==='initialize')send({id,result:{}})
 if(method==='thread/start'){
  if(!params.ephemeral||params.config['features.memories']!==false||params.approvalPolicy!=='never')process.exit(1)
  access=params.sandbox
  const roots=params.config['sandbox_workspace_write.writable_roots']
  if(access==='workspace-write'){
    const shared=process.env.FACTORY_TEAM_DIR
    if(shared){
      if(!['first','second'].includes(params.model)||roots[1]!==shared||params.config['shell_environment_policy.set'].FACTORY_TEAM_DIR!==shared)process.exit(5)
      writeFileSync(__filename+'.shared.'+params.model,shared)
      writeFileSync(shared+'/'+params.model,params.model)
    }
    if(roots.length!==(shared?2:1)||roots[0]!==process.env.TMPDIR||params.config['shell_environment_policy.set'].TMPDIR!==roots[0])process.exit(3)
    writeFileSync(__filename+'.scratch.'+params.model,roots[0])
    writeFileSync(roots[0]+'/temporary','scratch')
    if(params.model==='extra-root')roots.push('/tmp')
    if(params.model==='wrong-root')roots[0]='/tmp'
  }else if(roots.length)process.exit(4)
  const sandbox=access==='workspace-write'?{type:'workspaceWrite',networkAccess:params.model==='mismatch'?!params.config['sandbox_workspace_write.network_access']:params.config['sandbox_workspace_write.network_access'],writableRoots:params.config['sandbox_workspace_write.writable_roots'],excludeTmpdirEnvVar:true,excludeSlashTmp:true}:{type:'readOnly',networkAccess:false}
  send({id,result:{model:params.model==='silent-fallback'?'first':params.model,approvalPolicy:'never',sandbox,thread:{ephemeral:true,id:crypto.randomUUID()}}})
 }
 if(method!=='turn/start')return
 send({method:'turn/started',params:{turn:{id:'fixture'}}})
 const text=params.input[0].text
 if(text.startsWith('Act as the engineering manager.')){
   if(access!=='read-only')process.exit(2)
   const blocked=text.includes('NO-CREDENTIALS')
   const reconsider=text.includes('Review returned this copy again')&&text.includes('Stale total')&&text.includes('Old reply changed the invoice')
   const reason=reconsider?'Keep the highest received revision.':blocked?'NO-CREDENTIALS is required for this operation.':'Send a ballot with the exact affected labels.'
   emit({type:'agentMessage',text:JSON.stringify({action:blocked?'blocked':'delegate',reason})})
   send({method:'turn/completed',params:{turn:{status:'completed'}}})
   return
 }
 if(text.includes('BARRIER')){
   const marker=model=>__filename+'.'+model
   const peer={first:'second',second:'first','judge-a':'judge-b','judge-b':'judge-a'}[params.model]
   writeFileSync(marker(params.model),process.cwd())
   const deadline=Date.now()+5000
   while(!existsSync(marker(peer))){
     if(Date.now()>deadline)process.exit(2)
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10)
   }
   if(process.env.FACTORY_TEAM_DIR&&readFileSync(process.env.FACTORY_TEAM_DIR+'/'+peer,'utf8')!==peer)process.exit(6)
   if((text.includes('CANCEL')&&text.startsWith('Review'))||(text.includes('STALL')&&params.model==='second')){
     setTimeout(()=>{writeFileSync(marker('timeout'),'');process.exit(3)},10000)
     return
   }
   if(text.includes('STALL')) {
     send({method:'turn/completed',params:{turn:{status:'completed'}}})
     return
   }
 }
 if(text.includes('FOCUS')){
   const expected={first:'interfaces',second:'behavior','judge-a':'compatibility','judge-b':'coverage'}[params.model]
   const focus=text.split('\n').filter(line=>line.startsWith('Technical review focus:'))
   if(focus.length!==1||focus[0]!=='Technical review focus: '+expected||text.indexOf(focus[0])>text.indexOf('FOCUS'))process.exit(1)
 }
 const recovering=text.includes('Evidence recovery.')
 if(text.includes('RECOVER-LOOP')||text.includes('PARTIAL-RERUN')){
   const mark=__filename+'.turns-'+params.model
   const dirs=existsSync(mark)?JSON.parse(readFileSync(mark,'utf8')):[]
   if(dirs.length&&!recovering)process.exit(2)
   writeFileSync(mark,JSON.stringify([...dirs,process.cwd()]))
   emit({type:'agentMessage',text:'TEAM: I found a boundary case.'})
 }
 const run=dir=>{
  if(text.includes('RECOVER-LOOP')&&params.model==='judge-a'&&dir==='B'&&!recovering)return
  if(text.includes('RECOVER-LOOP')&&params.model==='first'){
   const turns=JSON.parse(readFileSync(__filename+'.turns-first','utf8')).length
   if(turns===1)return
   if(turns===2){
     emit({type:'commandExecution',command:'node --test example.test.cjs',status:'completed',exitCode:0,aggregatedOutput:'# pass 0'})
     return
   }
  }

  if(text.includes('FLAKY-REVIEW')&&params.model==='judge-a'&&!recovering&&!existsSync(__filename+'.red')){
    if(dir==='B'){writeFileSync(__filename+'.red','');return}
    emit({type:'commandExecution',command:'cd A && node --test example.test.cjs',status:'failed',exitCode:1,aggregatedOutput:'not ok 1 - answer\n# fail 1'})
    return
  }
  const result=spawnSync(process.execPath,['--test','example.test.cjs'],{cwd:dir||'.',encoding:'utf8'})
  const command=(dir?'cd '+dir+' && ':'')+'node --test example.test.cjs'
  let output=text.includes('EMPTY')?'# pass 0':result.stdout
  if(text.includes('PARTIAL-RERUN')){
    const turn=params.model==='first'?JSON.parse(readFileSync(__filename+'.turns-first','utf8')).length:3
    if(turn===1){
      emit({type:'commandExecution',command,status:'failed',exitCode:1,aggregatedOutput:'not ok 1 - one\nnot ok 2 - two\nnot ok 3 - three\n# fail 3'})
      emit({type:'fileChange',status:'completed',changes:[]})
    }
    output=['one','two','three'].slice(0,turn).map((name,i)=>'ok '+(i+1)+' - '+name+'\n').join('')+output
  }
  if(text.includes('IN-FLIGHT')&&params.model==='first'&&!recovering){
    send({method:'item/started',params:{item:{id:'inflight',type:'commandExecution',command}}})
    emit({type:'fileChange',status:'completed',changes:[]})
    emit({id:'inflight',type:'commandExecution',command,status:'completed',exitCode:0,aggregatedOutput:output})
    return
  }
  const code=readFileSync((dir?dir+'/':'')+'answer.cjs','utf8')
  if(text.includes('TIMED')){
    // Simulate the timing reporter separately from the real test run.
    const slow=text.includes('ALWAYS')||(params.model==='judge-b'&&code==='module.exports=42')
    const samples=[1,slow?155:100,200].map(ms=>'FACTORY_MS cold-start '+ms+'\n').join('')
    output=samples+(text.includes('TRUNCATE')&&dir?'x'.repeat(6100)+'\n':'')+output
  }
  if(text.includes('VERBOSE')){
    const omitted=text.includes('OMIT')&&params.model==='judge-b'&&!result.status
    const record=omitted?'':(result.status?'not ':'')+'ok 1 - earlier regression\n'
    output=record+'x'.repeat(6100)+'\n'+output
  }
  emit({type:'commandExecution',command:'/bin/zsh -lc "'+command+'"',status:result.status?'failed':'completed',exitCode:result.status,aggregatedOutput:output})
 }
 if(access==='workspace-write'&&text.startsWith('Verify the submitted patch')){
  if(!existsSync('answer.cjs'))process.exit(4)
  if(existsSync(__filename+'.mutate'))writeFileSync('answer.cjs','module.exports=42 // unintended rewrite')
  run('')
  emit({type:'agentMessage',text:'Rechecked saved submission'})
 }else if(access==='workspace-write'&&text.startsWith('Build')){
  if(text.includes('RESTORE-ME') && !existsSync('answer.cjs'))process.exit(2)
  if(text.includes('NO-CREDENTIALS')){
    emit({type:'agentMessage',text:'BLOCKED: NO-CREDENTIALS is missing.'})
    send({method:'turn/completed',params:{turn:{status:'completed'}}})
    return
  }
  const before=existsSync('answer.cjs')?readFileSync('answer.cjs','utf8'):''
  const bad=text.includes('BROKEN')||(text.includes('REPAIR')&&params.model==='first'&&!text.includes('Correct this'))
  const preferred=params.model==='first'&&!text.includes('SECOND-VARIANT')
  writeFileSync('answer.cjs',bad?'module.exports=0':preferred?'module.exports=42':'module.exports=6*7')
  if(text.includes('FIX-TIME')&&text.includes('cold-start median 155 ms exceeded'))writeFileSync('answer.cjs','module.exports=42 // corrected')
  if(text.includes('ADVANCE') && params.model==='first') {
    if(!before)writeFileSync('example.test.cjs',readFileSync('example.test.cjs','utf8')+"\nrequire('node:test')('later case',()=>require('node:assert/strict').notEqual(require('node:fs').readFileSync('answer.cjs','utf8'),'module.exports=21'))")
    writeFileSync('answer.cjs',!before?'module.exports=0':before==='module.exports=0'?'module.exports=21':'module.exports=42')
  }
  if(text.includes('COUNTEREXAMPLE') && text.includes('Investigate this independently'))writeFileSync('answer.cjs','module.exports=42 // fixed')
  if(text.includes('REPHRASED')&&params.model==='first'&&before){
    if(!text.includes('distinguish a receipt'))process.exit(3)
    const guided=text.includes('Keep the highest received revision.')&&text.includes('Old reply changed the invoice')
    writeFileSync('answer.cjs',guided?'module.exports=42 // reconciled':'module.exports=42 // read again')
  }
  if(text.includes('CHURN'))writeFileSync('answer.cjs','module.exports=42 // '+before.length)
  run('')
  if(text.includes('RECOVER-LOOP')&&params.model==='first'&&JSON.parse(readFileSync(__filename+'.turns-first','utf8')).length===3)
    emit({type:'fileChange',status:'completed',changes:[]})
  if(text.includes('REDIRECT'))writeFileSync('.git','gitdir: .')
  if(text.includes('REMOVE')&&(!text.includes('ONCE')||!text.includes('Your previous attempt removed test lines')))writeFileSync('example.test.cjs','')
  emit({type:'agentMessage',text:'Private builder notes'})
 }else if(access==='workspace-write'&&text.startsWith('Review')){
  if(text.includes('DIRTY-PROBE') && params.model==='judge-a'){
    const mark=__filename+'.dirty-probe'
    if (!text.includes('Clean review recovery.')) {
      writeFileSync(mark,process.cwd())
      writeFileSync('A/answer.cjs','module.exports=42 // contaminated')
      run('A')
      emit({type:'fileChange',status:'completed',changes:[]})
    } else if(readFileSync(mark,'utf8')===process.cwd() || readFileSync('A/answer.cjs','utf8').includes('contaminated')) process.exit(3)
  }
  if (text.includes('REVIEW-SETUP')) {
    for (const letter of ['A','B']) {
      const git=readFileSync(letter+'/.git','utf8')
      if(git.includes(process.cwd()+'/'))process.exit(3)
      require('node:fs').mkdirSync(letter+'/node_modules')
      writeFileSync(letter+'/node_modules/dependency.cjs','module.exports=42')
    }
    if(text.includes('TAMPER-SOURCE'))writeFileSync('A/answer.cjs','module.exports=42 // different patch')
  }
  if(/Private builder|SECOND-VARIANT/.test(text))process.exit(1)
  if(params.model==='judge-a'&&text.includes('MISSING-VOTE')&&!existsSync(__filename+'.recovered')){
    if(!recovering){run('A');run('B')}
    if(recovering && !params.outputSchema?.required.includes('vote'))process.exit(2)
    if(text.includes('Send a ballot with the exact affected labels.') && !text.includes('STUCK')){
      writeFileSync(__filename+'.recovered','')
      emit({type:'agentMessage',text:JSON.stringify({vote:'A',decision:'pass',repair:[],reason:'Reviewed both.'})})
    }else{
      emit({type:'agentMessage',text:JSON.stringify({decision:'continue',repair:['A'],reason:'MISSING-VOTE '+(text.includes('STUCK')?'STUCK':'')+' regression in A.'})})
    }
    send({method:'turn/completed',params:{turn:{status:'completed'}}})
    return
  }
  const partial=text.includes('PARTIAL-DEFECT')&&params.model==='judge-a'&&!recovering&&!existsSync(__filename+'.defect')
  run('A')
  if(partial)writeFileSync(__filename+'.defect','')
  else run('B')
  const preferredCode=text.includes('PREFER-PEER')?'6*7':'42'
  const vote=text.includes('TIE')?'A':readFileSync('A/answer.cjs','utf8').includes(preferredCode)?'A':'B'
  const repair=['A','B'].filter(label=>{
    const answer=readFileSync(label+'/answer.cjs','utf8')
    if(text.includes('REPHRASED'))return answer.includes('42')&&!answer.includes('reconciled')
    if(text.includes('OTHER-ONLY'))return answer==='module.exports=6*7'
    if(text.includes('COUNTEREXAMPLE'))return answer==='module.exports=42'
    return text.includes('CHURN')
  })
  if(partial)repair.push('A')
  if(text.includes('LATE-QA') && !text.includes('The QA manager owns real browser'))process.exit(2)
  const late=text.includes('LATE-QA') && !text.includes('Send a ballot with the exact affected labels.')
  let reason='Prefer the direct answer.'
  if(text.includes('REPHRASED')&&repair.length){
    if(!text.includes('trace what the client received'))process.exit(3)
    reason=readFileSync(repair[0]+'/answer.cjs','utf8').includes('again')?'Old reply changed the invoice.':'Stale total.'
  }
  const publicDefects=text.includes('COUNTEREXAMPLE') && repair.length ? {[repair[0]]:'A delayed reply replaced the edited total.'}:undefined
  const decision=late||text.includes('NO-ACCESS')?'blocked':repair.length||text.includes('BAD-DECISION')?'continue':'pass'
  emit({type:'agentMessage',text:JSON.stringify({vote,publicDefects,decision:text.includes('NO-DECISION')?undefined:decision,...(repair.length?{repair}:{}),reason:decision==='blocked'?'Missing local tool.':reason})})
 }else process.exit(1)
 send({method:'turn/completed',params:{turn:{status:'completed'}}})
})
`

function setup(t: TestContext): CandidateOptions {
  const original = process.env.HOME
  const cwd = mkdtempSync(join(tmpdir(), 'comparison-'))
  process.env.HOME = cwd
  t.after(() => {
    process.env.HOME = original
    rmSync(cwd, { recursive: true, force: true })
  })
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd,
      encoding: 'utf8',
    }).trim()
  git('init', '-q')
  writeFileSync(
    join(cwd, 'example.test.cjs'),
    "require('node:test')('answer',()=>require('node:assert/strict').equal(require('./answer.cjs'),42))\n",
  )
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'base')
  const commit = git('rev-parse', 'HEAD')
  const binary = join(cwd, 'fixture.cjs')
  writeFileSync(binary, fixture, { mode: 0o700 })
  writeFileSync(join(cwd, 'answer.cjs'), 'unrelated')
  return {
    cwd,
    commit,
    binary,
    task: 'Return 42',
    mode: 'split',
    models: ['first', 'second', 'judge-a', 'judge-b'],
    verify: 'node --test example.test.cjs',
    signal: new AbortController().signal,
  }
}

test('pinned shallow copy has no upstream, local edits or other refs and is discarded', async (t) => {
  const { cwd, commit } = setup(t)
  const copy = await withSnapshot(cwd, commit, async (dir) => {
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
    assert.equal(git('rev-parse', 'HEAD'), commit)
    assert.equal(git('for-each-ref'), '')
    assert.equal(git('remote'), '')
    assert.equal(existsSync(join(dir, 'answer.cjs')), false)
    return dir
  })
  assert.equal(existsSync(copy), false)
})

test('both stages overlap in distinct copies and publish in roster order', async (t) => {
  const options = setup(t)
  const progress: string[] = []
  const stages: [string, number[]][] = []
  const result = await runCandidates({
    ...options,
    onStage: (kind, slots) => stages.push([kind, slots]),
    task: 'BARRIER FOCUS',
    conversationFor: (slot, signal) =>
      slot < 2
        ? workConversation(
            { id: 'shared', conversational: true, phase: 'building' } as Ticket,
            signal,
            'Build',
            { id: 'engineer-' + slot, name: 'Ada', role: 'Builder', expertise: [] },
          )
        : undefined,
    specialties: ['interfaces', 'behavior', 'compatibility', 'coverage'],
    onProgress: (message) => progress.push(message),
  })
  assert.deepEqual(
    stages.map(([kind, slots]) => [kind, slots.length]),
    [
      ['building', 2],
      ['building', 1],
      ['review', 2],
      ['review', 1],
    ],
  )
  assert.deepEqual(progress, [
    'Round 1 · Builder 1 + Builder 2',
    'Round 1 · Blind reviewer 1 + Blind reviewer 2',
  ])
  assert.deepEqual(
    result.reports?.map((r) => r.candidate),
    [0, 1],
  )
  assert.deepEqual(
    result.evidence.map((e) => e.model),
    ['first', 'second', 'judge-a', 'judge-a', 'judge-b', 'judge-b'],
  )
  assert.match(result.assessment, /Reviewer 1.*\nReviewer 2/)
  const copies = options.models.map((model) => readFileSync(options.binary + '.' + model, 'utf8'))
  const scratch = options.models.map((model) =>
    readFileSync(options.binary + '.scratch.' + model, 'utf8'),
  )
  const folders = options.models
    .slice(0, 2)
    .map((model) => readFileSync(options.binary + '.shared.' + model, 'utf8'))
  assert.equal(folders[0], folders[1])
  assert.equal(existsSync(folders[0]), false)
  assert.equal(scratch.includes(folders[0]), false)
  assert.equal(new Set(scratch).size, 4)
  assert.ok(
    scratch.every((dir) => !existsSync(dir) && !copies.some((copy) => dir.startsWith(copy))),
  )
  assert.equal(new Set(copies).size, 4)
  assert.ok(copies.every((dir) => !existsSync(dir)))
})

test('failure interrupts the other builder and releases both copies before rejecting', async (t) => {
  const options = setup(t)
  await assert.rejects(
    runCandidates({ ...options, task: 'BARRIER STALL' }),
    /Couldn’t confirm a complete run of node --test example.test.cjs/,
  )
  for (const model of options.models.slice(0, 2)) {
    assert.ok(!existsSync(readFileSync(options.binary + '.' + model, 'utf8')))
  }
  assert.ok(!existsSync(options.binary + '.judge-a'))
  assert.ok(!existsSync(options.binary + '.timeout'))
})

test('operator cancellation stops both active reviewers and preserves the cancellation reason', async (t) => {
  const options = setup(t)
  const stop = new AbortController()
  const reason = new Error('Cancelled by operator')
  const cancelled = assert.rejects(
    runCandidates({ ...options, task: 'BARRIER CANCEL', signal: stop.signal }),
    (error) => error === reason,
  )
  const markers = options.models.slice(2).map((model) => options.binary + '.' + model)
  const deadline = Date.now() + 8000
  while (!markers.every((path) => existsSync(path)) && Date.now() < deadline) await delay(20)
  stop.abort(reason)
  await cancelled
  for (const marker of markers) assert.ok(!existsSync(readFileSync(marker, 'utf8')))
  assert.ok(!existsSync(options.binary + '.timeout'))
})

test('independent blind reviewers agree across reversed presentation orders', async (t) => {
  const options = setup(t)
  const result = await runCandidates({ ...options, mode: 'research' })
  assert.equal(result.winner, 0)
  assert.equal(result.evidence.length, 6)
  assert.match(result.reports![0].text, /Private builder notes/)
  assert.match(result.assessment, /Patch bytes/)
  assert.match(result.assessment, /Prefer the direct answer/)
  assert.match(result.patch, /\+module.exports=42/)
  assert.equal(readFileSync(join(options.cwd, 'answer.cjs'), 'utf8'), 'unrelated')
})

test('instruction variants share a builder model, position-only votes tie', async (t) => {
  const result = await runCandidates({
    ...setup(t),
    mode: 'instructions',
    models: ['first', 'first', 'judge-a', 'judge-b'],
    task: 'TIE',
    instructions: ['FIRST-VARIANT', 'SECOND-VARIANT'],
  })
  assert.equal(result.verdict, 'tie')
  assert.equal(result.patch, '')
  assert.match(result.alternatives![1], /6\*7/)
})

test('reproduced failure requires repair and fresh independent reruns', async (t) => {
  const progress: string[] = []
  const result = await runCandidates({
    ...setup(t),
    task: 'REPAIR VERBOSE',
    onProgress: (message) => progress.push(message),
  })
  assert.equal(progress[2], 'Round 2 · Builder 1')
  assert.equal(result.rounds, 2)
  assert.equal(result.winner, 0)
  assert.equal(result.evidence.filter((e) => e.exitCode !== 0).length, 3)
  assert.equal(result.evidence.filter((e) => e.role === 'reviewer' && e.round === 2).length, 4)
})

test('a revision can retire only the unanimously rejected alternative', async (t) => {
  const options = setup(t)
  const seed = (await runCandidates(options)).patch
  const revision = { ...options, seed, task: 'OTHER-ONLY' }
  const accepted = await runCandidates(revision)
  assert.equal(accepted.rounds, 1)
  assert.equal(accepted.winner, 0)
  assert.equal(accepted.unanimous, true)
  assert.equal(accepted.evidence.length, 6)
  assert.match(accepted.assessment, /discarded alternative/)
  assert.equal(accepted.alternatives, undefined)
  for (const task of ['OTHER-ONLY TIE', 'COUNTEREXAMPLE', 'OTHER-ONLY REPAIR']) {
    const disputed = await runCandidates({ ...revision, task })
    assert.ok(disputed.rounds > 1, task)
  }
})

test('evidence loops stay on the assigned copy and keep only a fresh complete proof', async (t) => {
  const options = setup(t)
  const notes: string[] = []
  const result = await runCandidates({
    ...options,
    task: 'RECOVER-LOOP',
    reportFor: (slot) => (kind, text) => notes.push(slot + ' ' + kind + ' ' + text),
  })
  assert.equal(result.verdict, 'winner')
  assert.equal(result.rounds, 1)
  assert.equal(result.evidence.length, 6)
  for (const [slot, count] of [4, 1, 2, 1].entries()) {
    const visits: string[] = JSON.parse(
      readFileSync(options.binary + '.turns-' + options.models[slot], 'utf8'),
    )
    assert.equal(visits.length, count)
    assert.equal(new Set(visits).size, 1)
    assert.equal(notes.filter((note) => note.startsWith(slot + ' retry ')).length, count - 1)
    assert.ok(notes.includes(slot + ' finding I found a boundary case.'))
  }
  assert.equal(result.evidence.filter((c) => c.model === 'judge-a').length, 2)
  assert.ok(notes.some((n) => n.startsWith('2 retry') && n.includes('other version')))
  assert.ok(notes.every((n) => !n.includes('Private builder notes')))
})
test('a failure before an edit survives and partial named reruns can keep improving', async (t) => {
  const notes: string[] = []
  const result = await runCandidates({
    ...setup(t),
    task: 'PARTIAL-RERUN',
    reportFor: () => (kind, text) => {
      if (kind === 'retry') notes.push(text)
    },
  })
  assert.equal(result.verdict, 'winner')
  assert.equal(notes.length, 2)
  assert.ok(notes.every((note) => note.includes('failed earlier')))
  for (const row of result.evidence.filter((c) => c.candidate === 0))
    assert.deepEqual(row.replayed, ['one', 'two', 'three'])
})
test('a reviewer filling a missing check cannot retract a repair request on unchanged code', async (t) => {
  const result = await runCandidates({ ...setup(t), task: 'PARTIAL-DEFECT' })
  assert.equal(result.rounds, 2)
  assert.equal(result.evidence.filter((e) => e.round === 2 && e.role === 'builder').length, 1)
})
test('a reviewer cannot overwrite a failure when filling a gap in the other copy', async (t) => {
  const result = await runCandidates({ ...setup(t), task: 'FLAKY-REVIEW' })
  assert.equal(result.rounds, 2)
  const red = result.evidence.find((e) => e.exitCode !== 0)!
  assert.equal(red.model, 'judge-a')
  assert.deepEqual(red.failedCases, ['answer'])
  for (const row of result.evidence.filter((c) => c.candidate === red.candidate && c.round === 2))
    assert.deepEqual(row.replayed, ['answer'])
})
test('a suite that started before the last edit needs a fresh launch', async (t) => {
  const notes: string[] = []
  const result = await runCandidates({
    ...setup(t),
    task: 'IN-FLIGHT',
    reportFor: () => (kind, text) => {
      if (kind === 'retry') notes.push(text)
    },
  })
  assert.equal(result.verdict, 'winner')
  assert.equal(notes.length, 1)
  assert.match(notes[0], /changed during/)
})
test('cancellation during a recovery prevents a follow-up launch', async (t) => {
  const options = setup(t)
  const stop = new AbortController()
  await assert.rejects(
    runCandidates({
      ...options,
      task: 'RECOVER-LOOP',
      signal: stop.signal,
      reportFor: () => (kind) => {
        if (kind === 'retry') stop.abort()
      },
    }),
    { name: 'AbortError' },
  )
  assert.equal(JSON.parse(readFileSync(options.binary + '.turns-first', 'utf8')).length, 1)
})

test('repeated identical unresolved evidence stops both candidates', async (t) => {
  const result = await runCandidates({ ...setup(t), task: 'BROKEN' })
  assert.equal(result.verdict, 'blocked')
  assert.equal(result.rounds, 2)
  assert.equal(result.patch, '')
  assert.equal(result.evidence.length, 12)
})

test('reject empty suites, cancelled or duplicate roles, and stale transitions', async (t) => {
  const options = setup(t)
  await assert.rejects(
    runCandidates({ ...options, task: 'EMPTY' }),
    /after retrying.*found no runnable tests/,
  )
  await assert.rejects(runCandidates({ ...options, models: ['a', 'b', 'b', 'd'] }), /roster/)
  const controller = new AbortController()
  await assert.rejects(
    runCandidates({ ...options, signal: controller.signal, onProgress: () => controller.abort() }),
    { name: 'AbortError' },
  )
  assert.equal(candidateTransition('reviewing', 'correct'), 'correcting')
  assert.equal(candidateTransition('correcting', 'cancel'), 'cancelled')
  assert.throws(() => candidateTransition('cancelled', 'built'))
  assert.equal(candidateTransition('rechecking', 'correct'), 'correcting')
  assert.throws(() => candidateTransition('building', 'decide'))
})

test('a first build discards a test rewrite and proves the replacement from a clean copy', async (t) => {
  const progress: string[] = []
  const result = await runCandidates({
    ...setup(t),
    task: 'REMOVE ONCE',
    onProgress: (line) => progress.push(line),
  })
  assert.equal(progress.filter((line) => line.includes('Retrying')).length, 2)
  assert.equal(result.evidence.length, 6)
  assert.ok(result.patch)
  assert.doesNotMatch(result.patch, /^-.*example.test.cjs/m)
})

test('Git redirection and removed tests invalidate the trial and retain earlier evidence', async (t) => {
  const options = setup(t)
  for (const task of ['REDIRECT', 'REMOVE']) {
    await assert.rejects(runCandidates({ ...options, task }), (error) => {
      assert.ok(error instanceof CandidateError)
      assert.match(error.message, task === 'REDIRECT' ? /metadata moved/ : /removed existing test/)
      assert.equal(error.partial.patch, '')
      assert.ok([1, 2].includes(error.partial.evidence.length))
      assert.ok(error.partial.evidence.every((e) => e.role === 'builder'))
      assert.equal(error.partial.verdict, 'blocked')
      return true
    })
  }
})

test('an invalid sandbox or model blocks that turn and prevents review', async (t) => {
  const options = setup(t)
  for (const bad of ['mismatch', 'silent-fallback', 'extra-root', 'wrong-root']) {
    await assert.rejects(
      runCandidates({ ...options, models: [bad, ...options.models.slice(1)] }),
      (error) => {
        assert.ok(error instanceof CandidateError)
        assert.ok(error.partial.evidence.every((e) => e.model === 'second'))
        assert.match(error.message, /model and sandbox/)
        assert.equal(existsSync(readFileSync(options.binary + '.scratch.' + bad, 'utf8')), false)
        return true
      },
    )
  }
})

const budget = { name: 'cold-start', maxMs: 100 }

test('passing suites above the median budget still block both candidates after correction', async (t) => {
  const result = await runCandidates({ ...setup(t), task: 'TIMED ALWAYS', budget })
  assert.equal(result.rounds, 2)
  assert.equal(result.verdict, 'blocked')
  assert.equal(result.patch, '')
  assert.equal(result.evidence.length, 12)
  for (const check of result.evidence) {
    assert.equal(check.exitCode, 0)
    assert.equal(check.elapsedMs, 155)
    assert.match(check.regression!, /cold-start median 155 ms exceeded the 100 ms budget/)
  }
})

test('one blind reviewer can reproduce a budget regression and require a correction', async (t) => {
  const result = await runCandidates({ ...setup(t), task: 'TIMED FIX-TIME', budget })
  assert.equal(result.winner, 0)
  assert.match(result.patch, /corrected/)
  assert.deepEqual(
    result.evidence.filter((e) => e.regression).map((e) => [e.round, e.model, e.candidate]),
    [[1, 'judge-b', 0]],
  )
  const reruns = result.evidence.filter((e) => e.round === 2)
  assert.equal(reruns.length, 5)
  assert.ok(reruns.every((e) => e.elapsedMs === 100 && !e.regression))
})

test('absent measurements in reviewer excerpts stop the run and preserve partial evidence', async (t) => {
  await assert.rejects(runCandidates({ ...setup(t), task: 'TIMED TRUNCATE', budget }), (error) => {
    assert.ok(error instanceof CandidateError)
    assert.match(error.message, /Missing comparable measurements for cold-start/)
    assert.equal(error.partial.rounds, 1)
    const evidence = error.partial.evidence
    assert.deepEqual(
      evidence.slice(0, 2).map((e) => e.elapsedMs),
      [100, 100],
    )
    assert.ok([4, 6].includes(evidence.length))
    assert.ok(evidence.slice(2).every((e) => e.role === 'reviewer' && e.elapsedMs === undefined))
    return true
  })
})

test('late reviewer cannot omit a previously failing case outside the persisted excerpt', async (t) => {
  await assert.rejects(runCandidates({ ...setup(t), task: 'REPAIR VERBOSE OMIT' }), (error) => {
    assert.ok(error instanceof CandidateError)
    assert.match(error.message, /Missing named rerun/)
    assert.equal(error.partial.rounds, 2)
    assert.equal(error.partial.evidence.at(-1)?.model, 'judge-b')
    assert.ok(error.partial.evidence.every((e) => !e.output.includes('earlier regression')))
    return true
  })
})

test('persistent reviewer timing evidence excludes the preferred candidate from selection', async (t) => {
  const result = await runCandidates({ ...setup(t), task: 'TIMED', budget })
  assert.equal(result.rounds, 2)
  assert.equal(result.winner, 1)
  assert.equal(result.unanimous, false)
  assert.match(result.patch, /6\*7/)
  assert.deepEqual(
    result.evidence.filter((e) => e.regression).map((e) => [e.round, e.model, e.candidate]),
    [
      [1, 'judge-b', 0],
      [2, 'judge-b', 0],
    ],
  )
})

test('a revision uses the proposed copy as its baseline and stops on repeated deletion of protected tests', async (t) => {
  const options = setup(t)
  const seed = (await runCandidates(options)).patch!
  assert.ok(seed)
  await withSnapshot(
    options.cwd,
    options.commit,
    async (dir) => {
      assert.match(readFileSync(join(dir, 'answer.cjs'), 'utf8'), /^module.exports=/)
    },
    seed,
  )
  const progress: string[] = []
  const retry = { ...options, seed, onProgress: (line: string) => progress.push(line) }
  const repaired = await runCandidates({ ...retry, task: 'REMOVE ONCE' })
  assert.equal(repaired.evidence.length, 6)
  assert.equal(progress.filter((p) => p.includes('Retrying')).length, 2)
  await assert.rejects(runCandidates({ ...retry, task: 'REMOVE' }), /removed existing test lines/)
  assert.equal(readFileSync(join(options.cwd, 'answer.cjs'), 'utf8'), 'unrelated')
})

test('a new counterexample continues after round two and all named failures must pass in every final check', async (t) => {
  const result = await runCandidates({ ...setup(t), task: 'ADVANCE' })
  assert.equal(result.winner, 0)
  assert.equal(result.rounds, 3)
  const final = result.evidence.filter((c) => c.candidate === 0 && c.round === 3)
  assert.equal(final.length, 3)
  for (const check of final) assert.deepEqual(check.replayed, ['answer', 'later case'])
  assert.equal(result.evidence.filter((c) => c.candidate === 1 && c.role === 'builder').length, 1)
})

test('a blind reviewer may ask for repair despite green tests, report a blocker or fail closed on malformed decisions', async (t) => {
  const options = setup(t)
  const handoffs: string[] = []
  const corrected = await runCandidates({
    ...options,
    task: 'COUNTEREXAMPLE',
    reportFor: () => (kind, text) => {
      if (kind === 'handoff') handoffs.push(text)
    },
  })
  assert.deepEqual(
    handoffs,
    Array(2).fill('Version 1 — A delayed reply replaced the edited total.'),
  )
  assert.equal(corrected.rounds, 2)
  assert.match(corrected.patch, /fixed/)
  const blocked = await runCandidates({ ...options, task: 'NO-ACCESS' })
  assert.equal(blocked.verdict, 'blocked')
  assert.equal(blocked.rounds, 1)
  assert.match(blocked.assessment, /Missing local tool/)
  for (const task of ['BAD-DECISION', 'NO-DECISION'])
    await assert.rejects(runCandidates({ ...options, task }), /Expected a blind vote/)
  const churn = await runCandidates({ ...options, task: 'CHURN' })
  assert.equal(churn.verdict, 'blocked')
  assert.equal(churn.rounds, 2)
  assert.match(churn.assessment, /without progress/)
})

function management(notes: string[]): NonNullable<CandidateOptions['manager']> {
  return {
    assignee: (slot) => ['Eli', 'Rosa', 'Nadia', 'Gus'][slot],
    report: (kind, text, to) => notes.push([kind, text, to].join(' ')),
  }
}

test('the manager compares successive reports even when a passing suite and wording change mask a repeated defect', async (t) => {
  const notes: string[] = []
  const result = await runCandidates({ ...setup(t), task: 'REPHRASED', manager: management(notes) })
  assert.equal(result.verdict, 'winner')
  assert.equal(result.rounds, 3)
  assert.match(result.patch, /reconciled/)
  assert.deepEqual(
    notes.filter((n) => n.includes('highest received revision')),
    ['handoff Keep the highest received revision. Eli'],
  )
  assert.equal(result.evidence.filter((e) => e.role === 'reviewer' && e.round === 3).length, 4)
  assert.equal(result.evidence.filter((e) => e.role === 'builder' && e.candidate === 1).length, 1)
})

test('manager redirects a malformed ballot without voting or erasing an earlier defect', async (t) => {
  const notes: string[] = []
  const result = await runCandidates({
    ...setup(t),
    task: 'MISSING-VOTE',
    manager: management(notes),
  })
  assert.equal(result.rounds, 2)
  assert.match(result.assessment, /regression in A/)
  assert.equal(result.evidence.filter((e) => e.role === 'reviewer').length, 8)
  assert.equal(result.evidence.filter((e) => e.role === 'builder').length, 3)
  assert.ok(notes.some((n) => n.includes('Both checks are recorded') && n.endsWith('Nadia')))
  assert.ok(notes.some((n) => n.includes('Send a ballot') && n.endsWith('Nadia')))
  assert.ok(notes.some((n) => n.includes('regression test')))
})

test('unresolved reports stop with two recoverable drafts, never approval or reused proof', async (t) => {
  const options = setup(t)
  const drafts: NonNullable<CandidateOptions['drafts']> = [undefined, undefined]
  const notes: string[] = []
  await assert.rejects(
    runCandidates({
      ...options,
      task: 'MISSING-VOTE STUCK',
      manager: management(notes),
      onDraft: (slot, draft) => {
        drafts[slot] = draft
      },
    }),
    (error: CandidateError) => {
      assert.equal(error.partial.patch, '')
      assert.equal(error.partial.winner, null)
      assert.equal(error.partial.verdict, 'blocked')
      assert.match(error.message, /Expected a blind vote/)
      return true
    },
  )
  assert.equal(notes.filter((n) => n.includes('Send a ballot')).length, 1)
  for (const draft of drafts) assert.match(draft!.patch, /answer.cjs/)
  const result = await runCandidates({ ...options, task: 'RESTORE-ME', drafts })
  assert.equal(result.evidence.length, 6)
  assert.equal(result.verdict, 'winner')
})

test('manager confirms real external dependency and stops with no retry loop', async (t) => {
  const notes: string[] = []
  await assert.rejects(
    runCandidates({
      ...setup(t),
      task: 'NO-CREDENTIALS',
      manager: management(notes),
      conversationFor: (slot, signal) =>
        slot < 2
          ? workConversation(
              { id: 'shared', conversational: true, phase: 'building' } as Ticket,
              signal,
              'Build',
              { id: 'engineer-' + slot, name: 'Ada', role: 'Builder', expertise: [] },
            )
          : undefined,
    }),
    /Blocked: NO-CREDENTIALS is required/,
  )
  assert.ok(notes.some((n) => n.startsWith('blocked ')))
  assert.ok(!notes.some((n) => n.startsWith('handoff ')))
})

test('a structured reviewer blocker goes to the manager and still needs both independent decisions', async (t) => {
  const notes: string[] = []
  const options = setup(t)
  const result = await runCandidates({
    ...options,
    manager: management(notes),
    task: 'LATE-QA',
    runtimeQA: true,
  })
  assert.equal(result.verdict, 'winner')
  assert.equal(result.rounds, 1)
  assert.equal(result.evidence.length, 6)
  assert.equal(notes.filter((n) => n.includes('Send a ballot')).length, 2)
  assert.ok(result.unanimous)
})

test('reviewers get private writable copies for dependency setup, but cannot return a modified patch', async (t) => {
  const opts = setup(t)
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        ...args,
      ],
      { cwd: opts.cwd, encoding: 'utf8' },
    ).trim()
  writeFileSync(join(opts.cwd, '.gitignore'), 'node_modules/\n')
  git('add', '.gitignore')
  git('commit', '-qm', 'Ignore dependencies')
  opts.commit = git('rev-parse', 'HEAD')
  const result = await runCandidates({ ...opts, task: 'REVIEW-SETUP' })
  assert.equal(result.verdict, 'winner')
  assert.equal(result.evidence.filter((e) => e.role === 'reviewer').length, 4)
  assert.doesNotMatch(result.patch, /dependency.cjs/)
  await assert.rejects(
    runCandidates({ ...opts, task: 'REVIEW-SETUP TAMPER-SOURCE' }),
    /Reviewer changed a trial copy/,
  )
  assert.equal(readFileSync(join(opts.cwd, 'answer.cjs'), 'utf8'), 'unrelated')
  assert.equal(existsSync(join(opts.cwd, 'node_modules')), false)
})

test('a disposable baseline rejects tracked and untracked source edits', async (t) => {
  const { cwd, commit } = setup(t)
  for (const path of ['answer.cjs', 'example.test.cjs']) {
    await assert.rejects(
      withSnapshot(cwd, commit, async (dir) => {
        writeFileSync(join(dir, path), 'untrusted change')
      }),
      /Baseline changed/,
    )
  }
  assert.equal(readFileSync(join(cwd, 'answer.cjs'), 'utf8'), 'unrelated')
})

test('a reviewer file edit discards its trial and both checks run on new copies', async (t) => {
  const opts = setup(t)
  const updates: string[] = []
  const result = await runCandidates({
    ...opts,
    task: 'DIRTY-PROBE',
    reportFor: () => (kind, body) => {
      if (kind === 'retry') updates.push(body)
    },
  })
  assert.equal(result.verdict, 'winner')
  assert.equal(result.evidence.length, 6)
  assert.equal(result.evidence.filter((e) => e.model === 'judge-a' && e.exitCode === 0).length, 2)
  assert.equal(updates.filter((s) => s.includes('fresh copies')).length, 1)
  assert.equal(existsSync(readFileSync(opts.binary + '.dirty-probe', 'utf8')), false)
})

test('managed red builds repair only the failed copy before paying for independent comparisons', async (t) => {
  const notes: string[] = []
  const options = setup(t)
  const result = await runCandidates({
    ...options,
    task: 'REPAIR VERBOSE',
    manager: management(notes),
  })
  assert.equal(result.winner, 0)
  assert.equal(result.rounds, 2)
  assert.match(result.assessment, /Deferred both blind reviews/)
  const ticket = { models: options.models, verify: options.verify } as Ticket
  assert.deepEqual(
    testedChanges(ticket, result).map((c) => c.candidate),
    [0],
  )
  for (const check of result.evidence.filter((e) => e.candidate === 0)) {
    assert.deepEqual(
      testedChanges(ticket, { ...result, evidence: result.evidence.filter((e) => e !== check) }),
      [],
    )
  }
  assert.deepEqual(result.deferredReviews, [1])
  for (const deferredReviews of [undefined, [], [1, 1], [1, 2], [2], [0, 1]])
    assert.deepEqual(testedChanges(ticket, { ...result, deferredReviews }), [])
  const noFailure = structuredClone(result)
  for (const e of noFailure.evidence) e.exitCode = 0
  assert.deepEqual(testedChanges(ticket, noFailure), [])
  const peer = await runCandidates({
    ...options,
    task: 'REPAIR VERBOSE PREFER-PEER',
    manager: management([]),
  })
  assert.equal(peer.winner, 1)
  assert.deepEqual(
    testedChanges(ticket, peer).map((c) => c.candidate),
    [1],
  )
  const partial = structuredClone(result)
  partial.evidence.push({ ...result.evidence.find((e) => e.role === 'reviewer')!, round: 1 })
  assert.deepEqual(testedChanges(ticket, partial), [])
  const missingReplay = structuredClone(result)
  delete missingReplay.evidence.find((e) => e.candidate === 0 && e.role === 'reviewer')!.replayed
  assert.deepEqual(testedChanges(ticket, missingReplay), [])
  assert.equal(result.evidence.filter((e) => e.round === 1 && e.role === 'reviewer').length, 0)
  assert.equal(result.evidence.filter((e) => e.round === 2 && e.role === 'builder').length, 1)
  assert.equal(result.evidence.filter((e) => e.round === 2 && e.role === 'reviewer').length, 4)
  assert.ok(result.evidence.some((e) => e.exitCode !== 0))
  for (const e of result.evidence.filter((e) => e.round === 2 && e.candidate === 0))
    assert.deepEqual(e.replayed, ['earlier regression', 'answer'])
})
test('a persistent failure goes to independent diagnosis instead of looping in preflight', async (t) => {
  const result = await runCandidates({ ...setup(t), task: 'BROKEN', manager: management([]) })
  assert.equal(result.verdict, 'blocked')
  assert.ok(result.evidence.some((e) => e.role === 'reviewer'))
  assert.equal(result.assessment.match(/Deferred both blind reviews/g)?.length, 1)
})

test('resume rechecks submitted versions without rebuilding, discards changed verification copies and keeps both independent reviews', async (t) => {
  const options = setup(t)
  const drafts: NonNullable<CandidateOptions['drafts']> = [undefined, undefined]
  await runCandidates({
    ...options,
    onDraft: (slot, draft) => {
      drafts[slot] = draft
    },
  })
  assert.ok(drafts.every((d) => d?.submitted))
  const stages = new Set<string>()
  const result = await runCandidates({
    ...options,
    drafts,
    onStage: (kind, _slots, rechecking) => {
      stages.add(rechecking ? 'verification' : kind)
    },
  })
  assert.deepEqual([...stages], ['verification', 'review'])
  assert.equal(result.reports?.filter((r) => r.text === 'Rechecked saved submission').length, 2)
  assert.equal(result.evidence.filter((e) => e.role === 'builder').length, 2)
  assert.equal(result.evidence.filter((e) => e.role === 'reviewer').length, 4)
  writeFileSync(options.binary + '.mutate', '')
  stages.clear()
  const recovered = await runCandidates({
    ...options,
    drafts,
    onStage: (kind, _slots, rechecking) => {
      stages.add(rechecking ? 'verification' : kind)
    },
  })
  assert.deepEqual([...stages], ['verification', 'building', 'review'])
  assert.equal(
    recovered.reports?.some((r) => r.text === 'Rechecked saved submission'),
    false,
  )
  assert.doesNotMatch(JSON.stringify(recovered), /unintended rewrite/)
  assert.equal(recovered.evidence.length, 6)
})
