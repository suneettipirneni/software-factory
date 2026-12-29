import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { channel } from 'node:diagnostics_channel'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { discoverProjects } from '../server/scopes.ts'

function git(cwd: string, ...args: string[]) {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=Factory',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    },
  )
}

type Race =
  | 'none'
  | 'ignored'
  | 'hidden'
  | 'lock'
  | 'delete'
  | 'hidden after staging'
  | 'revoke'
  | 'late delete'
async function deliver(t: TestContext, race: Race) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'factory-delivery-race-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const source = join(dir, 'source')
  mkdirSync(source)
  git(source, 'init', '-q', '-b', 'repair')
  writeFileSync(join(source, 'tracked'), 'original\n')
  writeFileSync(join(source, 'other'), 'unchanged\n')
  writeFileSync(join(source, '.gitignore'), 'ignored\n')
  git(source, 'add', '.')
  git(source, 'commit', '-qm', 'base')
  const head = git(source, 'rev-parse', 'HEAD').trim()
  writeFileSync(join(source, 'tracked'), 'repair\n')
  const patch = git(source, 'diff', '--full-index')
  const projects = await discoverProjects(source, '', join(dir, 'worktrees'))
  let revalidations = 0
  let checks = 0
  let destination = ''
  let intervened = false
  let applyStarted = false
  let revoked = false
  const spawning = channel('tracing:child_process.spawn:start')
  function trace(message: unknown) {
    const { options } = message as { options: { cwd: string; args: string[] } }
    if (!destination || options.cwd !== destination) return
    if (race === 'revoke' && options.args.includes('diff-files')) revoked = true
    if (options.args.includes('apply') && options.args.includes('--index')) applyStarted = true
  }
  spawning.subscribe(trace)
  t.after(() => {
    spawning.unsubscribe(trace)
  })
  function hiddenEdit() {
    git(destination, 'update-index', '--assume-unchanged', 'other')
    writeFileSync(join(destination, 'other'), 'operator\n')
    intervened = true
  }
  const { checkout, result } = await projects.deliver('root', {
    head,
    branch: 'delivery',
    prepared: { patch, paths: ['tracked'] },
    async revalidate() {
      if (++revalidations !== 2) return
      const records = git(source, 'worktree', 'list', '--porcelain', '-z').split('\0\0')
      const entry = records.find((record) =>
        record.split('\0').includes('branch refs/heads/delivery'),
      )
      if (!entry) throw Error('Delivery checkout missing during pre-stage validation')
      destination = entry.split('\0')[0].slice('worktree '.length)
      switch (race) {
        case 'ignored':
          writeFileSync(join(destination, 'ignored'), 'operator\n')
          intervened = true
          break
        case 'hidden':
          hiddenEdit()
          break
        case 'lock':
          git(source, 'worktree', 'lock', destination)
          intervened = true
          break
      }
    },
    check() {
      if (revoked) {
        intervened = true
        throw Error('Approval was reopened during the final diff check')
      }
      if (!destination || intervened) return
      const file = join(destination, 'tracked')
      // Count from the second revalidation. Check 2 precedes the final
      // status reads and check 3 runs after diff-files, just before apply.
      checks++
      if ((race === 'delete' && checks === 2) || (race === 'late delete' && checks === 3)) {
        unlinkSync(file)
        intervened = true
      }
      if (race === 'hidden after staging' && git(destination, 'show', ':tracked') === 'repair\n')
        hiddenEdit()
    },
  })

  // Stage errors become incomplete results, so confirm the intervention
  // actually ran and never treat a fixture error as a passing regression.
  assert.equal(revalidations, 2)
  assert.equal(checkout.path, destination)
  assert.equal(intervened, race !== 'none')
  assert.equal(git(source, 'diff', '--full-index'), patch)
  assert.equal(git(source, 'diff', '--cached'), '')
  assert.equal(git(destination, 'rev-parse', 'HEAD').trim(), head)
  assert.equal(git(destination, 'branch', '--show-current').trim(), 'delivery')
  assert.equal(result.phase, race === 'none' ? 'staged' : 'incomplete')
  const applied = race === 'none' || race === 'hidden after staging'
  assert.equal(applyStarted, applied, 'unexpected git apply --index dispatch')
  assert.equal(git(destination, 'diff', '--cached', '--full-index'), applied ? patch : '')
  if (race === 'delete' || race === 'late delete')
    assert.equal(existsSync(join(destination, 'tracked')), false)
  else
    assert.equal(
      readFileSync(join(destination, 'tracked'), 'utf8'),
      applied ? 'repair\n' : 'original\n',
    )
  if (race === 'ignored')
    assert.equal(readFileSync(join(destination, 'ignored'), 'utf8'), 'operator\n')
  if (race === 'hidden' || race === 'hidden after staging') {
    assert.equal(readFileSync(join(destination, 'other'), 'utf8'), 'operator\n')
    assert.equal(git(destination, 'ls-files', '-v', 'other'), 'h other\n')
  }
  if (race === 'lock') assert.match(git(source, 'worktree', 'list', '--porcelain'), /^locked$/m)
}

test('clean delivery stages exactly the approved patch in an independent checkout', (t) =>
  deliver(t, 'none'))
for (const race of ['ignored', 'hidden', 'lock'] as const) {
  test('delivery stops before staging on ' + race + ' during second revalidation', (t) =>
    deliver(t, race),
  )
}
test('deleting a preimage before the final status checks must not recreate it', (t) =>
  deliver(t, 'delete'))
test('revoking approval during diff-files stops delivery before git apply', (t) =>
  deliver(t, 'revoke'))
test('deleting a preimage at the last approval guard must not recreate it', (t) =>
  deliver(t, 'late delete'))
test('a hidden operator edit after staging prevents success and preserves both edits', (t) =>
  deliver(t, 'hidden after staging'))
