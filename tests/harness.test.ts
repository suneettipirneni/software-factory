import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionParams, type Request } from '../server/harness.ts'
import { agentNetwork } from '../server/codex/protocol.ts'
import { codexStream } from '../src/transcript/stream.ts'
import type { Entry } from '../src/tasks/types.ts'

test('agent networking defaults on without expanding filesystem permissions', () => {
  for (const setting of [undefined, '1']) {
    const builder = agentNetwork('workspace-write', setting, false)
    assert.equal(builder.config['sandbox_workspace_write.network_access'], true)
    assert.equal(builder.config.web_search, 'live')
    assert.deepEqual(builder.turn, {})
    const reviewer = agentNetwork('read-only', setting, false)
    assert.equal(reviewer.config.web_search, 'live')
    assert.equal(reviewer.config['sandbox_workspace_write.network_access'], false)
    assert.deepEqual(reviewer.turn.sandboxPolicy, { type: 'readOnly', networkAccess: true })
  }
})

test('preview-only QA, explicit opt-out and invalid overrides stay offline', () => {
  for (const access of ['read-only', 'workspace-write'] as const) {
    for (const [setting, preview] of [
      ['0', false],
      ['typo', false],
      [undefined, true],
      ['1', true],
    ] as const) {
      const policy = agentNetwork(access, setting, preview)
      assert.equal(policy.config.web_search, 'disabled')
      assert.equal(policy.config['sandbox_workspace_write.network_access'], false)
      assert.deepEqual(
        policy.turn,
        access === 'read-only' ? { sandboxPolicy: { type: 'readOnly', networkAccess: false } } : {},
      )
    }
  }
})

test('Codex command only accepts known permissions and effort, passing prompts over stdin', () => {
  const input: Request = { prompt: '--dangerous', access: 'read-only', effort: 'medium' }
  assert.equal(sessionParams('.', input).sandbox, 'read-only')
  assert.ok(!JSON.stringify(sessionParams('.', input)).includes(input.prompt))
  assert.throws(() => sessionParams('.', { ...input, thread: '-hello' }))
  assert.throws(() => sessionParams('.', { ...input, access: 'other' } as unknown as Request))
  assert.ok(sessionParams('.', { ...input, thread: crypto.randomUUID() }).threadId)
})
test('AI SDK stream updates tools and assembles incoming words without repeating completed text', async () => {
  let entries: Entry[] = []
  const stream = codexStream((next) => {
    entries = next
  })
  const item = { type: 'command_execution', command: 'npm test', id: '1' }
  for (const event of [
    { type: 'item.started', item },
    { type: 'item.completed', item: { ...item, aggregated_output: 'Passed', exit_code: 0 } },
    { type: 'agent_message.delta', item_id: '2', delta: '**Hello' },
    { type: 'agent_message.delta', item_id: '2', delta: ' world**' },
    { type: 'item.completed', item: { id: '2', type: 'agent_message', text: '**Hello world**' } },
    {
      type: 'item.completed',
      item: { id: '3', type: 'file_change', changes: [{ path: 'file.ts', kind: 'update' }] },
    },
    { type: 'turn.completed' },
  ])
    stream.write(JSON.stringify(event))
  await stream.close()
  assert.deepEqual(
    entries.map((e) => e.kind),
    ['tool', 'assistant', 'diff'],
  )
  assert.equal(entries[0].detail, 'Passed')
  assert.equal(entries[0].toolState, 'output-available')
  assert.equal(entries[1].text, '**Hello world**')
  assert.equal(entries[1].streaming, false)
})
