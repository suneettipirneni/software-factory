import { StringDecoder } from 'node:string_decoder'
import type { Readable } from 'node:stream'

// A partial line must never grow unbounded, even when the peer never sends LF.
export function readLines(
  stream: Readable,
  limit: number,
  receive: (line: string) => void,
  fail: (message: string) => void,
) {
  const decoder = new StringDecoder('utf8')
  let tail = ''
  let stopped = false
  function error(message: string) {
    if (!stopped) fail(message)
    stopped = true
  }
  stream.on('error', () => error('Codex output stream failed.'))
  stream.on('data', (chunk: Buffer) => {
    if (stopped) return
    const lines = (tail + decoder.write(chunk)).split('\n')
    tail = lines.pop()!
    if (tail.length > limit) return error('Codex exceeded the message limit.')
    for (const line of lines) {
      if (line.length > limit) return error('Codex exceeded the message limit.')
      if (line.trim()) receive(line)
    }
  })
  stream.on('end', () => {
    if (!stopped && tail.trim()) receive(tail + decoder.end())
  })
}
