import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { compileSource, replacement } from '../desktop/sourceBuild.ts'
import { desktopUpdates } from '../desktop/updates.ts'
import { factorySource } from '../shared/appUpdate.ts'

const sha = 'a'.repeat(40)
const other = 'b'.repeat(40)
test('only the advertised main commit can reach the frozen build', async () => {
  const commands: string[][] = []
  let head = other
  const command = async (tool: string, args: string[]) => {
    commands.push([tool, ...args])
    return head + '\n'
  }
  await assert.rejects(
    compileSource('../evil', command, () => {}),
    /Invalid/,
  )
  assert.equal(commands.length, 0)
  await assert.rejects(
    compileSource(sha, command, () => {}),
    /changed/,
  )
  assert.equal(
    commands.some((c) => c.includes('checkout') || c.includes('pnpm')),
    false,
  )
  head = sha
  await compileSource(sha, command, () => {})
  assert.ok(commands[1].includes(factorySource + '.git'))
  assert.deepEqual(commands.slice(-4), [
    ['git', 'checkout', '--quiet', '--detach', sha],
    ['pnpm', 'install', '--frozen-lockfile'],
    ['pnpm', 'exec', 'install-electron'],
    ['pnpm', 'desktop:package'],
  ])
})

test('a failed replacement restores the original app and a successful replacement retains a backup', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'factory-swap-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function bundle(name: string) {
    const path = join(root, name, 'Factory.app')
    for (const file of ['MacOS/Factory', 'Resources/app.asar', 'Info.plist']) {
      const target = join(path, 'Contents', file)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, name, { mode: 0o755 })
    }
    return path
  }
  const current = bundle('current'),
    staged = bundle('staged'),
    backup = join(root, 'backup.app')
  const content = (path: string) => readFileSync(join(path, 'Contents/Info.plist'), 'utf8')
  const install = replacement(current, staged, backup)
  assert.throws(
    () =>
      install((src, dst) => {
        if (src === staged) throw Error('failed')
        renameSync(src, dst)
      }),
    /failed/,
  )
  assert.equal(content(current), 'current')
  assert.equal(content(staged), 'staged')
  replacement(current, staged, backup)()
  assert.equal(content(current), 'staged')
  assert.equal(content(backup), 'current')
  assert.throws(() => install())
})

test('declined, concurrent and stale requests never replace a different revision', async () => {
  let confirm = false,
    builds = 0,
    installs = 0,
    busy = true
  const updater = desktopUpdates({
    current: '/app',
    confirm: () => confirm,
    build: async () => {
      builds++
      return {
        install: () => {
          installs++
        },
        backup: 'previous',
        discard: async () => {},
      }
    },
    restart: async (commit) => {
      if (busy) throw Error('busy')
      commit()
    },
  })
  const send = updater.request
  assert.equal(send('build', sha).phase, 'idle')
  confirm = true
  assert.equal(send('build', 'bad').phase, 'idle')
  assert.equal(send('build', sha).phase, 'building')
  send('build', other)
  send('install', sha)
  await setImmediate()
  assert.equal(builds, 1)
  assert.equal(installs, 0)
  assert.equal(send('install', other).phase, 'ready')
  assert.equal(send('install', sha).phase, 'installing')
  await setImmediate()
  assert.deepEqual(send('status', undefined), { phase: 'ready', sha, error: 'busy' })
  busy = false
  send('install', sha)
  send('install', sha)
  await setImmediate()
  assert.equal(installs, 1)
})
