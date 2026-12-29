import { parseTranscript } from './parse'

// Parse a fresh snapshot so truncation, in-place edits and incomplete lines all
// reconcile on the next write. Keep large JSONL and patch decoding off the UI.
self.onmessage = async (event: MessageEvent<File>) => {
  try {
    const text = await event.data.text()
    self.postMessage({ result: parseTranscript(text) })
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Could not read the log.',
      name: error instanceof Error ? error.name : 'Error',
    })
  }
}
