// Explicit --signed-in authorizes a Lead and two comparisons, up to 18 Codex turns.
// No candidate code is executed outside the Codex sandbox in a signed-in run.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { inspectProfile } from '../server/codex/profile.ts'
import { modelCatalog } from '../server/codex/models.ts'
import { productionService } from '../server/production/service.ts'
import { openStore } from '../server/storage.ts'
import type { ProductionAction } from '../shared/production/contracts.ts'

const mode = process.argv[2] ?? '--fixture'
if (!['--fixture', '--check', '--signed-in'].includes(mode) || process.argv.length > 3)
  throw Error('Choose --fixture, --check or --signed-in.')
const binary = mode === '--fixture' ? resolve('tests/fixtures/production-codex.cjs') : 'codex'
const home = mkdtempSync(join(tmpdir(), 'factory-production-smoke-'))
const cwd = join(home, 'project')
const project = 'local/project'
mkdirSync(cwd)
if (mode === '--fixture') process.env.HOME = home
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8' }).trim()

async function run() {
  git('init', '-q', '-b', 'main')
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 0\n')
  writeFileSync(
    join(cwd, 'answer.test.cjs'),
    "require('node:test')('the answer is 42',()=>require('node:assert/strict').equal(require('./answer.cjs'),42))\n",
  )
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', 'baseline')
  const base = git('rev-parse', 'HEAD')
  const catalog = modelCatalog(cwd, binary)
  if (mode !== '--fixture') {
    const profile = await inspectProfile(cwd, binary)
    if (profile.phase !== 'signed-in')
      throw Error(
        'Factory profile ' +
          profile.phase +
          '. Check Settings → Factory profile. No model turns started.',
      )
  }
  const models = [
    ...new Set(
      (await catalog())
        .filter((m) => !m.efforts.length || m.efforts.includes('medium'))
        .map((m) => m.id),
    ),
  ].slice(0, 4)
  assert.equal(models.length, 4, 'Need four available models with medium reasoning.')
  console.log({ mode, models, base })
  if (mode === '--check') return
  const db = openStore(cwd, ':memory:')
  const service = productionService({ cwd, binary, storage: db, check() {}, catalog })
  const read = () => db.readProduction(project)!
  function act(action: ProductionAction) {
    service.handle({ project, revision: read()?.revision ?? 0, action })
    return read().tickets[0]
  }
  async function wait() {
    let previous
    while (service.busy()) {
      const message = read().tickets[0].progress
      if (message !== previous) console.log(message)
      previous = message
      await delay(250)
    }
    return read().tickets[0]
  }
  try {
    const skills = {
      'design-principles': 'Preserve the CommonJS numeric export and existing tests.',
      'project-goals': 'The public answer must equal 42.',
      'empirical-research':
        'Run the failing Node test before and after. Prefer the smallest passing fix.',
    }
    act({ type: 'skills', skills })
    const { id } = act({
      type: 'intake',
      title: 'Correct the answer',
      source: 'answer.test.cjs',
      claim: 'answer.cjs exports 0. Change the value to 42 to satisfy the failing test.',
      goal: skills['project-goals'],
      principle: skills['design-principles'],
      verify: 'node --test',
      models,
    })
    act({ type: 'research', id })
    const research = await wait()
    assert.equal(research.phase, 'decision', research.error)
    assert.ok(research.observation && research.research, research.error)
    act({ type: 'build', id })
    const build = await wait()
    assert.ok(build.phase === 'choice' || build.phase === 'queued', build.error ?? build.phase)
    assert.ok(build.result)
    for (const comparison of [research.research, build.result]) {
      assert.equal(new Set(comparison.evidence.map((e) => e.model)).size, 4)
      console.log({
        verdict: comparison.verdict,
        rounds: comparison.rounds,
        checks: comparison.evidence.map(({ model, command, exitCode }) => ({
          model,
          command,
          exitCode,
        })),
      })
    }
    assert.equal(git('rev-parse', 'HEAD'), base)
    assert.equal(git('status', '--porcelain'), '')
    console.log({ mode, phase: build.phase, unchanged: true })
  } finally {
    service.close()
    db.close()
  }
}
try {
  await run()
} finally {
  rmSync(home, { recursive: true, force: true })
}
