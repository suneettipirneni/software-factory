import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verificationGuide } from '../server/codex/verificationGuide.ts'

test('reviewers challenge the risks of the assignment without assuming evidence', () => {
  const design = verificationGuide('Style the profile page', 'review')
  assert.match(design, /browser evidence/)
  assert.doesNotMatch(design, /replay seed|database|independent clients/)
  for (const role of ['plan', 'build', 'review'] as const) {
    const checks = verificationGuide('Concurrent updates to shared SQLite rosters', role)
    for (const subject of [
      'independent clients',
      'invariant',
      'replay seed',
      'unsaved drafts',
      'reopening',
      'supported caches',
      'final command',
    ])
      assert.ok(checks.includes(subject))
  }
})
