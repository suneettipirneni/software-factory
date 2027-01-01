import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, readFileSync, symlinkSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { temporary } from '../server/production/candidatesGit.ts'
import { privateDependencies } from '../server/production/privateDependencies.ts'

test('private pnpm copies execute tests independently and reject mismatches or escaping links', () =>
  temporary(async (root) => {
    const [source, a, b, c] = ['source', 'A', 'B', 'C'].map((n) => join(root, n))
    const lock = "lockfileVersion: '9.0'\nimporters:\n  .: {}\n"
    for (const dir of [source, a, b, c]) {
      mkdirSync(dir)
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { install: 'exit 1' } }))
      writeFileSync(join(dir, 'pnpm-lock.yaml'), lock)
      writeFileSync(
        join(dir, 'check.cjs'),
        "require('node:test')('local dependency',()=>require('node:assert').equal(require('demo'),42))",
      )
    }
    const modules = join(source, 'node_modules')
    const file = '.pnpm/demo.js'
    mkdirSync(join(modules, '.pnpm'), { recursive: true })
    writeFileSync(join(modules, '.pnpm/lock.yaml'), lock)
    writeFileSync(join(modules, file), 'module.exports=42')
    symlinkSync(file, join(modules, 'demo.js'))
    const provision = (dir: string) => privateDependencies(source, dir, AbortSignal.timeout(15000))
    const env = { ...process.env }
    delete env.NODE_TEST_CONTEXT
    for (const cwd of [a, b]) {
      assert.ok(await provision(cwd))
      assert.match(
        execFileSync(process.execPath, ['--test', 'check.cjs'], { env, cwd, encoding: 'utf8' }),
        /pass 1/,
      )
      writeFileSync(join(cwd, 'node_modules', file), 'broken')
    }
    assert.equal(readFileSync(join(modules, file), 'utf8'), 'module.exports=42')
    writeFileSync(join(c, 'pnpm-lock.yaml'), lock + 'changed')
    assert.equal(await provision(c), false)
    writeFileSync(join(c, 'pnpm-lock.yaml'), lock)
    symlinkSync(join(modules, file), join(modules, 'escape'))
    assert.equal(await provision(c), false)
    assert.ok(!existsSync(join(c, 'node_modules')))
  }))
