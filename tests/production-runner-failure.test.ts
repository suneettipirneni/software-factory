import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  runnerGuidance,
  runnerMessage,
  pausedGuidance,
} from '../shared/production/runnerGuidance.ts'
import { reportedFailure } from '../server/codex/runnerFailure.ts'

const privateDetail = 'test-token /private/example https://example.invalid/login'
const cases = [
  [
    'usage limit',
    { codexErrorInfo: 'usageLimitExceeded' },
    'The runner reported a usage limit. Wait for capacity to become available, then retry.',
  ],
  [
    'interrupted stream',
    { codexErrorInfo: { responseStreamDisconnected: {} } },
    'The runner connection was interrupted. Check the connection and retry.',
  ],
  [
    'login required',
    { message: 'Authentication required.' },
    'The runner could not authenticate. Sign in under Settings → Factory profile, then retry.',
  ],
  [
    'listed model rejected',
    { message: "The 'listed' model is not supported with this account." },
    'The runner rejected the selected model. Check its availability and selection, then retry.',
  ],
  [
    'incidental login text',
    { message: 'Failed to save login preferences.' },
    'The runner failed and the cause is unknown. You can retry manually.',
  ],
] as const

for (const [name, detail, expected] of cases) {
  test(name + ' produces fixed guidance for RPC and terminal notifications', () => {
    const error = {
      ...detail,
      message: ('message' in detail ? detail.message + ' ' : '') + privateDetail,
    }
    const events = [
      { error },
      { method: 'turn/completed', params: { turn: { status: 'failed', error } } },
      { method: 'error', params: { willRetry: false, error } },
    ]
    for (const event of events) {
      const cause = reportedFailure(event)
      assert.ok(cause)
      assert.equal(runnerGuidance[cause], expected)
    }
  })
}

test('retry notices and successful completions never report terminal failures (seed 8251)', () => {
  let seed = 8251
  for (let step = 0; step < 128; step++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const error = cases[seed % cases.length][1]
    const event =
      seed & 0x100
        ? { method: 'error', params: { error, willRetry: true } }
        : { method: 'turn/completed', params: { turn: { status: 'completed', error } } }
    assert.equal(reportedFailure(event), undefined, JSON.stringify({ step, event }))
  }
})

test('ambiguous and malformed diagnostics stay unknown', () => {
  for (const message of [
    null,
    {},
    '',
    'Usage limit settings could not be read.',
    'Unexpected failure. Please run codex login.',
    'Unauthorized filesystem operation while saving login history.',
    privateDetail,
  ]) {
    assert.equal(reportedFailure({ error: { message } }), 'unknown')
  }
})

test('older text-only usage and stream errors carry the same actions', () => {
  assert.equal(reportedFailure({ error: { message: "You've hit your usage limit." } }), 'usage')
  assert.equal(
    reportedFailure({ error: { message: 'stream disconnected before completion' } }),
    'connection',
  )
})

test('Team only displays exact public runner guidance alongside saved drafts', () => {
  for (const message of Object.values(runnerGuidance)) {
    assert.equal(pausedGuidance(message), message)
    assert.equal(pausedGuidance(message + privateDetail), 'Verification is incomplete.')
  }
  assert.equal(
    pausedGuidance('The isolated Codex turn failed. Check the Factory login and model selection.'),
    runnerGuidance.unknown,
  )
})

test('an explicit model code survives an unknown tag and only the pinned model is displayed', () => {
  assert.equal(
    reportedFailure({ error: { codexErrorInfo: 'other', data: { code: 'model_not_found' } } }),
    'model',
  )
  const message = runnerMessage('model', 'three')
  assert.equal(pausedGuidance(message, ['one', 'three']), message)
  assert.equal(pausedGuidance(message, ['one']), 'Verification is incomplete.')
})

test('discovery failures have a safe next action', () => {
  for (const message of [
    'Model discovery timed out.',
    'Codex could not list models. Check the CLI connection.',
  ]) {
    assert.match(pausedGuidance(message), /Recheck Codex in Settings/)
    assert.equal(pausedGuidance(message + privateDetail), 'Verification is incomplete.')
  }
})
