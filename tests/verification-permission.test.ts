import assert from 'node:assert/strict'
import test from 'node:test'
import { passTransition, permitsVerification } from '../server/codex/verificationPass.ts'

const review = 'Independent read-only Factory review and local testing are authorized.'
const repair = 'Edit only ledger.mjs with apply_patch. Run node --test ledger.test.mjs.'

const defect =
  'Checkout defect · Stop over-discounted orders from creating debt. Reproduce, repair netCents and verify with node --test. Preserve existing behavior for normal discounts.'

test('delegated checkout defect describes the behavior to prevent, not a stop request', () => {
  for (const instructions of [repair, review]) {
    const prompt = instructions + '\n\n' + defect
    assert.equal(permitsVerification(prompt), true, prompt)
    assert.equal(permitsVerification(defect + '\n\n' + instructions), true)
    assert.equal(permitsVerification(prompt + ' Then stop.'), false)
    assert.equal(permitsVerification(prompt + ' Do not run tests.'), false)
  }
  assert.equal(permitsVerification('Stop duplicate submissions and verify with tests.'), true)
  assert.equal(permitsVerification('Fix the stop button and run tests.'), true)
})

test('a file edit boundary and authorized read-only review permit verification', () => {
  for (const request of [
    review,
    repair,
    repair + ' ' + review,
    'Edit only `src/ledger.mjs` and run node --test.',
    'Edit only ledger.mjs. ' + review,
    'Run node --test. Edit only ledger.mjs with apply_patch.',
    'Work only in this disposable fixture. ' +
      review +
      ' Do not commit, use the network or delegate.',
  ])
    assert.equal(permitsVerification(request), true, request)
})

test('positive instructions cannot override testing prohibitions or a stop', () => {
  for (const restriction of [
    'Stop.',
    'Please stop',
    'STOP!',
    'Stop it.',
    'Stop everything.',
    'Stop right now.',
    'Stop now and wait.',
    'Stop once the patch is ready.',
    'Stop testing.',
    'Stop running commands.',
    'Stop all work.',
    'Stop the independent review.',
    'Stop if anything fails.',
    'Stop\nRun tests only on request.',
    'Then stop here.',
    'Stop before review.',
    'Stop after applying the patch.',
    'Edit only.',
    'Patch only.',
    'One turn.',
    'No follow-up.',
    'No read-only review.',
    'Do not run the tests.',
    'Don’t execute commands.',
    'Never use tools.',
    'Skip verification.',
    'Avoid running checks.',
    'Without testing.',
    'Only run node --test.',
    'Only use read-only commands.',
    'Testing is not authorized.',
    'Independent review is forbidden.',
    'Do not edit only ledger.mjs and run tests.',
  ]) {
    for (const request of [restriction, review + ' ' + restriction, restriction + ' ' + repair])
      assert.equal(permitsVerification(request), false, request)
  }
  assert.equal(permitsVerification('Edit only ledger.mjs with apply_patch.'), false)
})

test('late completion cannot cancel or advance a newer verification turn, and denial is terminal', () => {
  const done = {
    type: 'complete' as const,
    turn: 'first',
    gap: true,
    permitted: permitsVerification(repair + '\n\n' + defect),
    progress: true,
  }
  const queued = passTransition({ phase: 'working' }, done)
  assert.equal(queued.phase, 'requested')
  assert.equal(passTransition(queued, { type: 'started', turn: 'first' }), queued)
  const second = passTransition(queued, { type: 'started', turn: 'second' })
  const next = passTransition(second, { ...done, turn: 'second' })
  const third = passTransition(next, { type: 'started', turn: 'third' })
  assert.equal(third.phase, 'verifying')
  assert.equal(passTransition(third, done), third)
  assert.equal(passTransition(third, { ...done, turn: 'second', permitted: false }), third)
  const stopped = passTransition(third, {
    ...done,
    turn: 'third',
    permitted: permitsVerification('Stop.'),
  })
  assert.equal(stopped.phase, 'finished')
  assert.equal(passTransition(stopped, done), stopped)
  assert.equal(
    passTransition({ phase: 'working' }, { ...done, permitted: false }).phase,
    'finished',
  )
})
