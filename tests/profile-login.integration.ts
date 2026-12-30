import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { mkdtempSync, realpathSync, existsSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { startFactory } from '../server/service.ts'
import { modelCatalog } from '../server/codex/models.ts'
import { profileId } from '../server/codex/home.ts'

function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-login-')))
  const env = { HOME: process.env.HOME, FACTORY_DB: process.env.FACTORY_DB }
  Object.assign(process.env, { HOME: root, FACTORY_DB: ':memory:' })
  t.after(() => {
    for (const [k, v] of Object.entries(env))
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    rmSync(root, { recursive: true, force: true })
  })
  const binary = join(root, 'fake')
  writeFileSync(
    binary,
    `#!/usr/bin/env node
import {appendFileSync,existsSync,writeFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
const signed=()=>existsSync('signed')
if(process.argv[2]==='login'){
 if(process.argv[3]==='status'){
 if(!signed())console.error('Not logged in')
 process.exit(signed()?0:1)
 }
 appendFileSync('started',process.env.CODEX_HOME+'\\n')
 console.error('private diagnostic')
 if(existsSync('fail'))process.exit(1)
 const timer=setInterval(()=>{if(existsSync('allow')){writeFileSync('signed','');process.exit(0)}},10)
}else if(process.argv[2]==='--version'){console.log('fixture')}
else createInterface({input:process.stdin}).on('line',line=>{
 const {method,id}=JSON.parse(line)
 if(!id)return
 const data=[{model:signed()?'after':'before'}]
 console.log(JSON.stringify({id,result:method==='initialize'?{}:{data}}))
})
`,
    { mode: 0o700 },
  )
  return { root, binary }
}
test('login binds to the active profile, suppresses duplicates and refreshes models', async (t) => {
  const { root, binary } = setup(t)
  const server = await startFactory(root, 0, resolve('dist'), binary)
  try {
    let pin = ''
    async function post(api: string, body: unknown = {}, signal?: AbortSignal) {
      return fetch(server.url + '/api/' + api, {
        method: 'POST',
        signal,
        headers: {
          Origin: server.url,
          'X-Factory': '1',
          'Content-Type': 'application/json',
          ...(pin ? { 'X-Factory-Root': pin } : {}),
        },
        body: JSON.stringify(body),
      })
    }
    const id = profileId(root)
    const login = (signal?: AbortSignal) => post('codex-login', { id }, signal)
    assert.equal((await login()).status, 400)
    pin = (await (await post('info')).json()).rootPin
    assert.equal((await post('codex-login', { id, command: 'other' })).status, 400)
    assert.equal((await post('codex-login', { id: '0'.repeat(24) })).status, 400)
    const path = join(root, 'started')
    assert.ok(!existsSync(path))
    const fail = join(root, 'fail')
    writeFileSync(fail, '')
    const error = await login()
    assert.equal(error.status, 400)
    assert.doesNotMatch(await error.text(), /private diagnostic/)
    rmSync(fail)
    const model = async () => (await (await post('models')).json())[0].id
    assert.equal(await model(), 'before')
    const cancel = new AbortController()
    const canceled = login(cancel.signal).catch(() => null)
    const attempts = () => readFileSync(path, 'utf8').trim().split('\n')
    for (let i = 0; i < 200 && attempts().length < 2; i++) await delay(10)
    assert.equal(attempts().length, 2)
    assert.equal((await login()).status, 400)
    cancel.abort()
    assert.equal(await canceled, null)
    await delay(150)
    writeFileSync(join(root, 'allow'), '')
    assert.deepEqual(await (await login()).json(), { phase: 'signed-in', id })
    assert.equal(await model(), 'after')
    assert.equal((await login()).status, 200)
    assert.deepEqual(attempts(), Array(3).fill(join(root, '.software-factory', 'codex', id)))
  } finally {
    server.close()
  }
})
test('model discovery shares in-flight loads and rejects an invalidated result', async (t) => {
  const { root, binary } = setup(t)
  const catalog = modelCatalog(root, binary)
  const original = catalog()
  assert.equal(catalog(), original)
  catalog.invalidate()
  const fresh = catalog()
  await assert.rejects(original, /profile changed/)
  assert.equal((await fresh)[0].id, 'before')
})

test('one app login covers sibling projects without sharing the login request identity', async (t) => {
  const { root, binary } = setup(t)
  const old = process.env.FACTORY_CODEX_PROFILE
  process.env.FACTORY_CODEX_PROFILE = 'app'
  t.after(() => {
    if (old === undefined) delete process.env.FACTORY_CODEX_PROFILE
    else process.env.FACTORY_CODEX_PROFILE = old
  })
  const a = mkdtempSync(join(root, 'a-')),
    b = mkdtempSync(join(root, 'b-'))
  writeFileSync(
    binary,
    `#!/usr/bin/env node
import {existsSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const marker=join(process.env.CODEX_HOME,'fixture-login')
if(process.argv[2]==='--version'){console.log('fixture');process.exit()}
if(process.argv[2]!=='login')process.exit(2)
if(process.argv[3]==='status'){
 if(existsSync(marker))process.exit()
 console.error('Not logged in')
 process.exit(1)
}
writeFileSync(marker,'fixture',{flag:'wx'})
`,
  )
  const one = await startFactory(a, 0, resolve('dist'), binary)
  t.after(() => one.close())
  const two = await startFactory(b, 0, resolve('dist'), binary)
  t.after(() => two.close())
  async function client(url: string) {
    let pin = ''
    const post = (api: string, body: unknown = {}) =>
      fetch(url + '/api/' + api, {
        method: 'POST',
        headers: {
          Origin: url,
          'X-Factory': '1',
          'Content-Type': 'application/json',
          ...(pin ? { 'X-Factory-Root': pin } : {}),
        },
        body: JSON.stringify(body),
      })
    pin = (await (await post('info')).json()).rootPin
    return {
      status: async () => (await post('codex-profile')).json(),
      login: (id: string) => post('codex-login', { id }),
    }
  }
  const first = await client(one.url),
    second = await client(two.url)
  const from = await first.status(),
    to = await second.status()
  assert.equal(from.phase, 'signed-out')
  assert.equal(to.phase, 'signed-out')
  assert.equal(from.id, 'app-' + profileId(a))
  assert.equal(to.id, 'app-' + profileId(b))
  assert.equal((await second.login(from.id)).status, 400)
  assert.equal((await first.login(profileId(a))).status, 400)
  assert.equal((await first.status()).phase, 'signed-out')
  assert.equal((await first.login(from.id)).status, 200)
  assert.deepEqual(await second.status(), { ...to, phase: 'signed-in' })
  assert.ok(existsSync(join(root, '.software-factory', 'codex', 'app', 'fixture-login')))
  assert.ok(!existsSync(join(root, '.codex')))
})
