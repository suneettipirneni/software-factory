import { test } from 'node:test'
import assert from 'node:assert/strict'
import { candidateTransition as transition } from '../shared/production/candidates.ts'
test('exhaustive candidate control model has no route from a failed build to a decision without review', () => {
  const phases = [
    'ready',
    'building',
    'reviewing',
    'correcting',
    'rechecking',
    'finished',
    'failed',
    'cancelled',
  ] as const
  const events = ['start', 'built', 'repairBuild', 'correct', 'decide', 'fail', 'cancel'] as const
  for (const phase of phases)
    for (const event of events) {
      const terminal = ['finished', 'failed', 'cancelled'].includes(phase)
      const review = ['reviewing', 'rechecking'].includes(phase)
      const build = ['building', 'correcting'].includes(phase)
      const allowed =
        !terminal &&
        (event === 'cancel' ||
          event === 'fail' ||
          (phase === 'ready' && event === 'start') ||
          (review && (event === 'correct' || event === 'decide')) ||
          (build && (event === 'built' || event === 'repairBuild')))
      if (!allowed) {
        assert.throws(() => transition(phase, event))
        continue
      }
      const next = transition(phase, event)
      if (event === 'repairBuild' || event === 'correct') assert.equal(next, 'correcting')
      if (next === 'finished') assert.ok(review && event === 'decide')
      if (event === 'built') assert.equal(next, phase === 'building' ? 'reviewing' : 'rechecking')
      if (event === 'start') assert.equal(next, 'building')
      if (event === 'fail') assert.equal(next, 'failed')
      if (event === 'cancel') assert.equal(next, 'cancelled')
      if (event === 'decide') assert.equal(next, 'finished')
    }
})
