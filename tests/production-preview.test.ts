import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Ticket } from '../shared/production/contracts.ts'
import { preview } from '../server/production/preview.ts'

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-preview-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'user.name=Test',
        '-c',
        'user.email=t@localhost',
        ...args,
      ],
      { cwd, encoding: 'utf8' },
    ).trim()
  git('init', '-q', '-b', 'fixture')
  git('commit', '--allow-empty', '-qm', 'base')
  const base = git('rev-parse', 'HEAD')
  const path = join(cwd, 'index.html')
  function readTicket() {
    git('add', '.')
    const tree = git('write-tree')
    const commit = git('commit-tree', tree, '-p', base, '-m', 'preview')
    return { phase: 'queued', base, approval: { commit, branch: 'refs/heads/fixture' } } as Ticket
  }
  return { cwd, path, readTicket }
}

test('preview reads only the prepared regular file without running it', (t) => {
  const { cwd, path, readTicket } = fixture(t)
  const html = '<button>Draft</button><script>throw Error("Never run on the server")</script>'
  writeFileSync(path, html)
  const ticket = readTicket()
  writeFileSync(path, 'Unapproved working copy')
  assert.equal(preview(cwd, ticket), html)
  assert.equal(preview(cwd, { ...ticket, phase: 'landed' }), undefined)
  assert.equal(preview(cwd, { ...ticket, base: '0'.repeat(40) }), undefined)
  assert.equal(preview(cwd, { ...ticket, approval: undefined }), undefined)
  assert.equal(
    preview(cwd, { ...ticket, approval: { commit: 'HEAD', branch: 'fixture' } }),
    undefined,
  )
})
test('preview excludes missing entries, links, binary and oversized snapshots', (t) => {
  const { cwd, path, readTicket } = fixture(t)
  assert.equal(preview(cwd, readTicket()), undefined)
  writeFileSync(path, Buffer.from([255, 254]))
  assert.equal(preview(cwd, readTicket()), undefined)
  writeFileSync(path, 'x'.repeat(512 * 1024))
  assert.equal(preview(cwd, readTicket())?.length, 512 * 1024)
  writeFileSync(path, 'x'.repeat(512 * 1024 + 1))
  assert.equal(preview(cwd, readTicket()), undefined)
  rmSync(path)
  writeFileSync(join(cwd, 'other'), 'unrelated')
  symlinkSync('other', path)
  assert.equal(preview(cwd, readTicket()), undefined)
})
