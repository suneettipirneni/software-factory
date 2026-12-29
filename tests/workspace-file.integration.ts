import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, renameSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { openStore } from '../server/storage.ts'
import { workspaceFile } from '../server/workspaceFile.ts'
import { discoverProjects, identity } from '../server/scopes.ts'

for (const legacy of [false, true])
  test(
    'replacement checkout has a separate journal and owner lock, legacy=' + legacy,
    async (t) => {
      const dir = realpathSync(mkdtempSync(join(tmpdir(), 'factory-db-')))
      t.after(() => rmSync(dir, { recursive: true, force: true }))
      const path = join(dir, 'repo')
      mkdirSync(path)
      writeFileSync(join(path, 'package.json'), '{}')
      const prior = join(
        dir,
        createHash('sha256').update(path).digest('hex').slice(0, 20) + '.sqlite',
      )
      if (legacy) openStore(path, prior).close()
      const file = () => workspaceFile(path, identity(path)!, dir)
      const original = file()
      assert.equal(original === prior, legacy)
      const db = openStore(path, original)
      t.after(() => db.close())
      db.start('original', 'read-only')
      const scopes = await discoverProjects(dir, '')
      const listing = await scopes.handle('root', { action: 'list' })
      const nested = await scopes.checkout(listing.choices.find((x) => x.path === path)!.id)
      assert.equal(workspaceFile(nested.path, nested.key, dir), original)
      assert.throws(() => openStore(path, file()), /another Factory/)
      renameSync(path, join(dir, 'saved'))
      mkdirSync(path)
      assert.notEqual(file(), original)
      const next = openStore(path, file())
      assert.equal(next.find('original'), undefined)
      next.close()
      renameSync(path, join(dir, 'replacement'))
      renameSync(join(dir, 'saved'), path)
      assert.equal(file(), original)
      assert.ok(db.find('original'))
    },
  )
