import { readJournal } from '../src/tasks/eventReader.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTranscript } from '../src/transcript/parse.ts'
import { codexStream } from '../src/transcript/stream.ts'
import type { Entry } from '../src/tasks/types.ts'

function change(id: string, ...changes: unknown[]) {
  return { type: 'item.completed', item: { type: 'file_change', id, changes } }
}
const edit = (diff: string) => ({ path: 'src/账.ts', diff })
async function verify(events: unknown[], expected: string[]) {
  const lines = events.map((event) => JSON.stringify(event))
  const replay = parseTranscript(lines.join('\n'))
  const diffs = (entries: Entry[]) => entries.filter((e) => e.kind === 'diff')
  assert.deepEqual(
    diffs(replay.entries).map((e) => e.detail),
    expected,
  )
  let live: Entry[] = []
  const frames: string[][] = []
  const stream = codexStream((entries) => {
    live = entries
    frames.push(diffs(entries).map((e) => e.detail!))
  })
  for (const line of lines) stream.write(line)
  await stream.close()
  for (const frame of frames) assert.deepEqual(frame, expected.slice(0, frame.length))
  assert.deepEqual(diffs(live), diffs(replay.entries))
  return replay
}

test('same path edits keep completion order, including identical content and intervening tools', async () => {
  const first = change('a', edit('+1'), edit('+2'))
  const command = { type: 'command_execution', id: 'cmd', command: 'ls' }
  const result = await verify(
    [
      { ...first, type: 'item.started' },
      { type: 'item.started', item: command },
      first,
      change('b', edit('+2')),
      { type: 'item.completed', item: command },
      first,
      change('c', edit('+3')),
      { type: 'turn.completed' },
      first,
    ],
    ['+1', '+2', '+2', '+3'],
  )
  assert.deepEqual(
    result.entries.map((e) => e.kind),
    ['tool', 'diff', 'diff', 'diff', 'diff'],
  )
})
test('malformed changes warn, keep valid siblings and allow corrected completions', async () => {
  const result = await verify(
    [
      change('broken', null, { path: 'z', diff: 2 }),
      change('broken', edit('+fixed')),
      change('mixed', edit('+a'), { path: ' ', diff: '+bad' }, edit('+b')),
      change('meta', { path: 'removed', kind: 'delete' }),
    ],
    ['+fixed', '+a', '+b', 'delete'],
  )
  assert.equal(result.skipped, 3)
  assert.equal(result.entries.filter((e) => e.kind === 'status').length, 2)
})
test('a rejected change cannot become a patch until a new turn reuses the ID', async () => {
  const event = change('p', edit('+ok'))
  await verify(
    [
      { ...event, item: { ...event.item, status: 'declined' } },
      event,
      { type: 'turn.completed' },
      change('late', edit('+late')),
      { type: 'turn.started' },
      event,
      event,
    ],
    ['+ok'],
  )
})
test('Codex raw patches preserve CRLF file sections, skip incomplete input and ignore duplicate call IDs', async () => {
  const patch = (input: string) => ({
    type: 'response_item',
    payload: { type: 'custom_tool_call', name: 'apply_patch', input, call_id: 'patch' },
  })
  const raw =
    '*** Begin Patch\r\n*** Add File: a.ts\r\n+first\r\n*** Update File: a.ts\r\n@@\r\n+second\r\n'
  const complete = patch(raw + '*** End Patch\r\n')
  const result = await verify([patch(raw), complete, complete], ['+first', '@@\n+second'])
  assert.deepEqual(
    result.entries.map((e) => e.text),
    ['a.ts', 'a.ts'],
  )
  assert.equal(result.skipped, 1)
})

test(
  'streamed UTF-8 fragments and overlapping replay offsets preserve patch order on reload',
  { timeout: 4000 },
  async (t) => {
    const records = [
      change('a', edit('+first')),
      change('b', edit('+é')),
      change('a', edit('+first')),
      { type: 'turn.completed' },
    ].map((event, seq) => JSON.stringify({ ...event, seq }) + '\n')
    const wire = records.join('') + '{"type":"end","outcome":"completed","resumable":true}\n'
    const offsets: number[] = []
    let entries: Entry[] = []
    const stream = codexStream((next) => {
      entries = next
    })
    let resolve!: () => void, reject!: (reason: unknown) => void
    const done = new Promise<void>((yes, no) => {
      resolve = yes
      reject = no
    })
    const cancel = readJournal(
      async (offset) => {
        offsets.push(offset)
        if (offset === 0) return new Response(records[0] + records[1].slice(0, -5))
        return new Response(
          new ReadableStream({
            start(controller) {
              for (const b of new TextEncoder().encode(wire)) controller.enqueue(Uint8Array.of(b))
              controller.close()
            },
          }),
        )
      },
      {
        write: stream.write,
        status() {},
        finish() {
          void stream.close().then(resolve, reject)
        },
      },
    )
    t.after(cancel)
    await done
    assert.deepEqual(offsets, [0, 1])
    assert.deepEqual(
      entries.map((e) => e.detail),
      ['+first', '+é'],
    )
    assert.deepEqual(entries, parseTranscript(records.join('')).entries)
  },
)

test('completed command labels replace provisional input in place during streaming and replay', async () => {
  const start = { type: 'command_execution', id: 'a', command: 'pnpm test' }
  const finish = {
    ...start,
    command: 'cat price.mjs',
    aggregated_output: 'subtotal - discount',
    exit_code: 0,
  }
  const other = {
    ...start,
    id: 'b',
    command: 'node --test',
    aggregated_output: 'failure',
    exit_code: 1,
  }
  const lines = [
    { type: 'item.started', item: start },
    { type: 'item.completed', item: other },
    { type: 'item.completed', item: finish },
    { type: 'turn.completed' },
  ].map((event) => JSON.stringify(event))
  let live: Entry[] = []
  const stream = codexStream((entries) => {
    live = entries
  })
  for (const line of lines) stream.write(line)
  await stream.close()
  for (const entries of [live, parseTranscript(lines.join('\n')).entries]) {
    assert.deepEqual(
      entries.map((e) => [e.text, e.detail]),
      [
        ['Run  cat price.mjs', 'subtotal - discount'],
        ['Run  node --test', 'failure'],
      ],
    )
  }
  assert.equal(live[0].toolState, 'output-available')
  assert.equal(live[1].toolState, 'output-error')
})
