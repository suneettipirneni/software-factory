import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  renameSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { codexEnvironment, codexProfile, profileId } from '../server/codex/home.ts'
import { profileState, initialProfile, loginCommand } from '../src/workspace/profileState.ts'

test('profiles isolate sibling checkouts, replaced directories and parent credentials', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'factory-homes-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const a = join(root, 'a'),
    b = join(root, 'b')
  mkdirSync(a)
  mkdirSync(b)
  const old = join(root, '.codex')
  mkdirSync(old)
  writeFileSync(join(old, 'auth.json'), 'desktop')
  const isolated = { FACTORY_CODEX_PROFILE: 'checkout' }
  const env = codexEnvironment(a, root, {
    ...isolated,
    PATH: '/bin',
    CODEX_HOME: old,
    CODEX_SQLITE_HOME: old,
    CODEX_THREAD_ID: 'desktop',
    OPENAI_API_KEY: 'desktop',
    GITHUB_TOKEN: 'desktop',
    FACTORY_DB: 'private',
  })
  const path = env.CODEX_HOME
  assert.deepEqual(env, { PATH: '/bin', HOME: root, CODEX_HOME: path, CODEX_SQLITE_HOME: path })
  assert.equal(existsSync(join(path, 'auth.json')), false)
  assert.equal(codexEnvironment(a, root, isolated).CODEX_HOME, path)
  assert.notEqual(codexEnvironment(b, root, isolated).CODEX_HOME, path)
  renameSync(a, join(root, 'removed'))
  mkdirSync(a)
  assert.notEqual(codexEnvironment(a, root, isolated).CODEX_HOME, path)
  mkdirSync(join(a, '.git'))
  const git = codexEnvironment(a, root, isolated).CODEX_HOME
  symlinkSync(old, join(git, 'sessions'), 'dir')
  assert.throws(() => codexEnvironment(a, root, isolated), /private Codex profile/)
  renameSync(git, git + '-old')
  symlinkSync(old, git, 'dir')
  assert.throws(() => codexEnvironment(a, root, isolated), /private Codex profile/)
})
test('profile checks reject stale responses, do not insert server text into commands and recover', () => {
  const id = 'a'.repeat(24)
  const first = profileState(initialProfile, {
    type: 'result',
    attempt: 1,
    profile: { phase: 'signed-out', id },
  })
  assert.equal(
    loginCommand(first),
    'CODEX_HOME="$HOME/.software-factory/codex/' + id + '" codex login',
  )
  const next = profileState(first, { type: 'refresh' })
  assert.equal(profileState(next, { type: 'refresh' }), next)
  assert.equal(
    profileState(next, { type: 'result', attempt: 1, profile: { phase: 'signed-in', id } }),
    next,
  )
  const failed = profileState(next, {
    type: 'result',
    attempt: 2,
    profile: { phase: 'unknown', id: '$(pwd)' },
  })
  assert.equal(failed.phase, 'failed')
  assert.equal(loginCommand(failed), undefined)
  assert.equal(
    profileState(profileState(failed, { type: 'refresh' }), {
      type: 'result',
      attempt: 3,
      profile: { phase: 'signed-in', id },
    }).phase,
    'signed-in',
  )
})

test('login requires a signed-out profile, binds replies to it and drops canceled results', () => {
  const id = 'a'.repeat(24)
  const login = { type: 'login' } as const
  const success = { type: 'result', attempt: 2, profile: { phase: 'signed-in', id } } as const
  assert.equal(profileState(initialProfile, login), initialProfile)
  const signing = profileState(
    profileState(initialProfile, {
      type: 'result',
      attempt: 1,
      profile: { id, phase: 'signed-out' },
    }),
    login,
  )
  assert.equal(signing.phase, 'authorizing')
  assert.equal(profileState(signing, login), signing)
  assert.equal(loginCommand(signing), undefined)
  const canceled = profileState(signing, { type: 'cancel' })
  assert.equal(profileState(canceled, success), canceled)
  assert.equal(
    profileState(signing, { ...success, profile: { ...success.profile, id: 'b'.repeat(24) } })
      .phase,
    'failed',
  )
  assert.equal(profileState(signing, success).phase, 'signed-in')
})

test('the app profile is the default and its checkout binding is never a shell path', (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'factory-shared-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const checkout = join(home, 'project')
  mkdirSync(checkout)
  const env = codexEnvironment(checkout, home, {
    FACTORY_CODEX_PROFILE: 'app',
    CODEX_HOME: '/other',
  })
  assert.equal(env.CODEX_HOME, join(home, '.software-factory', 'codex', 'app'))
  assert.equal(env.CODEX_SQLITE_HOME, env.CODEX_HOME)
  assert.notEqual(
    codexEnvironment(checkout, home, { FACTORY_CODEX_PROFILE: 'other' }).CODEX_HOME,
    env.CODEX_HOME,
  )
  const id = 'app-' + '1'.repeat(24)
  const inspect = (id: string) =>
    profileState(initialProfile, {
      type: 'result',
      attempt: 1,
      profile: { id, phase: 'signed-out' },
    })
  assert.equal(
    loginCommand(inspect(id)),
    'CODEX_HOME="$HOME/.software-factory/codex/app" codex login',
  )
  for (const bad of ['app', id + '/', id + '$(pwd)', 'app-../other']) {
    assert.equal(inspect(bad).phase, 'failed')
    assert.equal(loginCommand(inspect(bad)), undefined)
  }
  const signing = profileState(inspect(id), { type: 'login' })
  assert.equal(
    profileState(signing, {
      type: 'result',
      attempt: 2,
      profile: { id: id.slice(4), phase: 'signed-in' },
    }).phase,
    'failed',
  )
})

test('automatic selection keeps old sessions private and ignores empty probe folders', (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'factory-upgrade-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const a = join(home, 'a'),
    b = join(home, 'b')
  mkdirSync(a)
  mkdirSync(b)
  const old = codexProfile(a, home, { FACTORY_CODEX_PROFILE: 'checkout' })
  const fresh = codexProfile(b, home, {})
  assert.equal(fresh.env.CODEX_HOME, join(home, '.software-factory', 'codex', 'app'))
  assert.equal(codexProfile(a, home, {}).env.CODEX_HOME, fresh.env.CODEX_HOME)
  assert.notEqual(codexProfile(a, home, {}).id, fresh.id)
  mkdirSync(join(old.env.CODEX_HOME, 'sessions'))
  assert.deepEqual(codexProfile(a, home, {}), old)
  assert.equal(old.id, profileId(a))
  const forced = codexProfile(a, home, { FACTORY_CODEX_PROFILE: 'app' })
  assert.equal(forced.env.CODEX_HOME, fresh.env.CODEX_HOME)
  assert.equal(existsSync(join(forced.env.CODEX_HOME, 'sessions')), false)
  assert.deepEqual(codexProfile(a, home, {}), old)
  renameSync(old.env.CODEX_HOME, old.env.CODEX_HOME + '-saved')
  symlinkSync(fresh.env.CODEX_HOME, old.env.CODEX_HOME, 'dir')
  assert.throws(() => codexProfile(a, home, {}), /private Codex profile/)
})

test('device login uses the active Factory home and accepts only built-in launchers', () => {
  const id = 'b'.repeat(24)
  const inspect = (id: string, launcher: string) =>
    profileState(initialProfile, {
      type: 'result',
      attempt: 1,
      profile: { id, phase: 'signed-out', launcher },
    })
  const path = '/Applications/Codex.app/Contents/Resources/codex'
  assert.equal(
    loginCommand(inspect('app-' + id, path), 'device'),
    'CODEX_HOME="$HOME/.software-factory/codex/app" ' + path + ' login --device-auth',
  )
  assert.equal(
    loginCommand(inspect(id, '$(pwd)'), 'device'),
    'CODEX_HOME="$HOME/.software-factory/codex/' + id + '" codex login --device-auth',
  )
  assert.equal(loginCommand(inspect('../other', path), 'device'), undefined)
})
