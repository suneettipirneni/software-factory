import { readUIMessageStream, type UIMessageChunk, type UIMessage } from 'ai'
import type { Entry, Stage } from '../tasks/types.ts'
import { parseTranscript, patchJournal, reviewText } from './parse.ts'
import { failedTool } from '../../shared/review.ts'

// Codex emits whole agent messages as well as item lifecycles. Keep each tool
// call in its original position while the AI SDK reconciles its eventual output.
export function codexStream(onMessage: (entries: Entry[], stage: Stage) => void) {
  let controller!: ReadableStreamDefaultController<UIMessageChunk>
  const stream = new ReadableStream<UIMessageChunk>({
    start(c) {
      controller = c
    },
  })
  const patches = patchJournal()
  const outputs = new Map<string, string>()
  const durations = new Map<string, number>()
  const times = new Map<string, string>()
  const tools = new Map<string, string>()
  const texts = new Map<string, string>()
  const messageTimes: { time: string; review: boolean }[] = []
  let stage: Stage = 'Planning',
    seq = 0
  function write(line: string) {
    const { type, item, delta, item_id, timestamp, verification, sessionReview } = JSON.parse(line)
    const id = String(item?.id || item_id || 'event-' + seq++)
    if (timestamp && !times.has(id)) times.set(id, timestamp)
    if (type === 'item.completed' && timestamp && times.has(id))
      durations.set(id, Math.max(0, Date.parse(timestamp) - Date.parse(times.get(id)!)))
    const send = (chunk: UIMessageChunk) => controller.enqueue(chunk)
    if (type === 'command.delta') {
      outputs.set(id, ((outputs.get(id) || '') + delta).slice(-50000))
      send({
        type: 'tool-output-available',
        toolCallId: id,
        output: outputs.get(id),
        dynamic: true,
        preliminary: true,
      })
      return
    }
    if (type === 'turn.started' && !verification && !sessionReview) {
      patches.boundary(type)
      stage = 'Planning'
      return
    }
    if (type === 'turn.completed' && !verification && !sessionReview) {
      patches.boundary(type)
      stage = 'Review'
      return
    }
    if (type === 'agent_message.delta' || item?.type === 'agent_message') {
      if (!texts.has(id)) {
        messageTimes.push({ time: timestamp, review: sessionReview === 'reviewing' })
        send({ type: 'text-start', id })
        texts.set(id, '')
      }
      const current = texts.get(id)!
      // A completed item may repeat the full message after individual deltas.
      const text = delta ?? item?.text?.slice(current.length)
      if (text && type !== 'item.started') {
        texts.set(id, current + text)
        send({ type: 'text-delta', id, delta: text })
      }
      if (type === 'item.completed') {
        send({ type: 'text-end', id })
        texts.delete(id)
      }
      return
    }
    const parsed = parseTranscript(line, patches)
    for (const entry of parsed.entries) {
      if (parsed.stage !== 'Planning') stage = parsed.stage
      if (entry.kind === 'tool') {
        if (parsed.stage === 'Planning' && !/^(Run +)?(pwd|ls|cat)\b/.test(entry.text))
          stage = 'Building'
        const finalCommand =
          type === 'item.completed' &&
          item?.type === 'command_execution' &&
          typeof item.command === 'string' &&
          item.command.trim()
        if (!tools.has(id) || (finalCommand && tools.get(id) !== entry.text)) {
          send({
            type: 'tool-input-available',
            toolCallId: id,
            toolName: 'codex',
            dynamic: true,
            input: entry.text,
          })
          tools.set(id, entry.text)
        }
        if (type === 'item.completed') {
          if (failedTool(item))
            send({
              type: 'tool-output-error',
              toolCallId: id,
              errorText: entry.detail || 'Command failed',
              dynamic: true,
            })
          else
            send({
              type: 'tool-output-available',
              toolCallId: id,
              output: entry.detail || outputs.get(id) || '',
              dynamic: true,
            })
        }
      } else send({ type: 'data-entry', data: entry })
    }
  }
  const finished = (async () => {
    for await (const message of readUIMessageStream({ stream, terminateOnError: true }))
      onMessage(entriesFrom(message, times, durations, messageTimes), stage)
  })()
  return {
    write,
    close() {
      controller.close()
      return finished
    },
  }
}
function entriesFrom(
  message: UIMessage,
  times: Map<string, string>,
  durations: Map<string, number>,
  messageTimes: { time: string; review: boolean }[],
) {
  let turn = 0
  const entries: Entry[] = []
  for (const part of message.parts) {
    if (part.type === 'text') {
      const meta = messageTimes[turn++]
      const text = meta?.review ? reviewText(part.text, part.state === 'streaming') : part.text
      if (text)
        entries.push({
          kind: 'assistant',
          text,
          time: meta?.time,
          streaming: part.state === 'streaming',
        })
    }
    if (part.type === 'dynamic-tool')
      entries.push({
        kind: 'tool',
        text: String(part.input),
        time: times.get(part.toolCallId),
        durationMs: durations.get(part.toolCallId),
        detail: String(part.output || part.errorText || ''),
        toolState:
          part.state === 'output-available' && part.preliminary ? 'input-available' : part.state,
      })
    if (part.type === 'data-entry') entries.push(part.data as Entry)
  }
  return entries
}
