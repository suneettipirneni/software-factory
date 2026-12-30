import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launch } from '../server/harness.ts'
import { runnerAvailability } from '../server/codex/availability.ts'
import { listModels } from '../server/codex/models.ts'
import { inspectProfile } from '../server/codex/profile.ts'
import { profileId } from '../server/codex/home.ts'

test('all Codex entry points use the same private home and never retry a missing desktop thread', async (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-entry-')))
  const cwd = join(temp, 'checkout')
  mkdirSync(cwd)
  const inherited = { ...process.env }
  t.after(() => {
    for (const key of Object.keys(overrides)) {
      if (inherited[key] === undefined) delete process.env[key]
      else process.env[key] = inherited[key]
    }
    rmSync(temp, { recursive: true, force: true })
  })
  const overrides = {
    FACTORY_CODEX_PROFILE: 'checkout',
    HOME: temp,
    CODEX_HOME: join(temp, 'desktop'),
    CODEX_SQLITE_HOME: join(temp, 'shared'),
    CODEX_THREAD_ID: 'parent',
    OPENAI_API_KEY: 'desktop-only',
  }
  Object.assign(process.env, overrides)
  const binary = join(temp, 'codex')
  writeFileSync(
    binary,
    `#!/usr/bin/env node
import {appendFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
const log=method=>appendFileSync('calls',JSON.stringify([method,process.env.CODEX_HOME,process.env.CODEX_SQLITE_HOME,process.env.CODEX_THREAD_ID,process.env.OPENAI_API_KEY])+'\\n')
if(process.argv[2]==='login'){log('login');console.error('Not logged in\\nprivate diagnostic'); process.exit(1)}
if(process.argv[2]==='--version'){log('version');console.log('codex-cli test');process.exit()}
createInterface({input:process.stdin}).on('line',line=>{
 const {method,id}=JSON.parse(line)
 if(!id)return
 if(method==='initialize')return console.log(JSON.stringify({id,result:{}}))
 log(method)
 if(method==='model/list')return console.log(JSON.stringify({id,result:{data:[]}}))
 console.log(JSON.stringify({id,error:{message:method==='thread/resume'?'no rollout found for thread id':'Not logged in'}}))
})
`,
    { mode: 0o700 },
  )
  const id = profileId(cwd)
  const expected = join(temp, '.software-factory', 'codex', id)
  assert.equal((await runnerAvailability(cwd, binary).check()).phase, 'ready')
  assert.deepEqual(await inspectProfile(cwd, binary), { phase: 'signed-out', id })
  assert.deepEqual(await listModels(cwd, binary), [])
  for (const thread of [undefined, crypto.randomUUID()]) {
    const job = launch(
      cwd,
      { prompt: 'Test', thread, access: 'read-only', effort: 'medium' },
      binary,
    )
    while (!job.done) await once(job.updates, 'update')
    assert.equal(job.outcome, 'failed')
    assert.match(job.events.at(-1)!, thread ? /isolated checkout profile/ : /Checkout profile/)
  }
  const calls = readFileSync(join(cwd, 'calls'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.deepEqual(
    calls,
    ['version', 'login', 'model/list', 'thread/start', 'thread/resume'].map((method) => [
      method,
      expected,
      expected,
      null,
      null,
    ]),
  )
})
