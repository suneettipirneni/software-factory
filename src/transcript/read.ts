import type { parseTranscript } from './parse'

export function readTranscript(file: File) {
  if (file.size > 16 * 1024 * 1024) throw Error('Choose a log no larger than 16 MB.')
  return new Promise<ReturnType<typeof parseTranscript>>((resolve, reject) => {
    const worker = new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' })
    worker.onerror = () => {
      worker.terminate()
      reject(Error('Could not load the transcript reader.'))
    }
    worker.onmessage = ({ data }) => {
      worker.terminate()
      if (data.error) reject(new DOMException(data.error, data.name))
      else resolve(data.result)
    }
    worker.postMessage(file)
  })
}
