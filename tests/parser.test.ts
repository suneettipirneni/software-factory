import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTranscript } from '../src/transcript/parse.ts'

function read(...events: unknown[]) {
  return parseTranscript(events.map((e) => JSON.stringify(e)).join('\n'))
}
test('Codex exec commands, patches and completion', () => {
  const result = read(
    { type: 'item.completed', item: { type: 'agent_message', text: 'running checks' } },
    {
      type: 'item.completed',
      item: { type: 'command_execution', command: 'npm test', aggregated_output: '7 passed' },
    },
    {
      type: 'item.completed',
      item: { type: 'file_change', changes: [{ path: 'src/demo.ts', kind: 'update' }] },
    },
    { type: 'turn.completed' },
  )
  assert.equal(result.agent, 'Codex')
  assert.equal(result.entries[1].detail, '7 passed')
  assert.equal(result.entries[2].text, 'src/demo.ts')
  assert.equal(result.stage, 'Review')
})
test('Codex session files show the conversation and actions only', () => {
  const result = read(
    ...[
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Run tests' }] },
      { type: 'reasoning', text: 'omit' },
      {
        type: 'custom_tool_call',
        name: 'apply_patch',
        input: '*** Begin Patch\n*** Update File: x.ts\n@@\n-old\n+new\n*** End Patch',
      },
      { type: 'function_call', name: 'exec_command', arguments: '{"cmd":"npm test"}' },
    ].map((payload) => ({ type: 'response_item', payload })),
  )
  assert.equal(result.entries.length, 3)
  assert.equal(result.entries[1].detail, '@@\n-old\n+new')
  assert.equal(result.stage, 'Testing')
})
test('Claude Code logs render edits and skip hidden or invalid records', () => {
  const event = {
    type: 'assistant',
    message: {
      content: [
        { type: 'thinking', thinking: 'omit' },
        { type: 'text', text: 'Editing now' },
        {
          type: 'tool_use',
          name: 'Edit',
          input: { file_path: 'index.ts', old_string: 'one', new_string: 'two' },
        },
      ],
    },
  }
  const result = parseTranscript(JSON.stringify(event) + '\n{"invalid"')
  assert.equal(result.agent, 'Claude')
  assert.equal(result.stage, 'Building')
  assert.equal(result.entries.length, 2)
  assert.equal(result.entries[1].detail, '-one\n+two')
  assert.equal(result.skipped, 1)
})
test('a running command is replaced by its output when complete', () => {
  const command = { type: 'command_execution', command: 'npm test', id: 'call_1' }
  const result = read(
    { type: 'item.started', item: command },
    { type: 'item.completed', item: { ...command, aggregated_output: 'done' } },
  )
  assert.equal(result.entries.length, 1)
  assert.equal(result.entries[0].detail, 'done')
})
test('failed file edits remain visible without offering an unapplied patch for review', () => {
  const result = read({
    type: 'item.completed',
    item: { type: 'file_change', status: 'declined', changes: [{ path: 'a.ts', diff: '+new' }] },
  })
  assert.equal(result.entries.length, 1)
  assert.equal(result.entries[0].kind, 'status')
  assert.equal(result.entries[0].text, 'File change declined · a.ts')
})
