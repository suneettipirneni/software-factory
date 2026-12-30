export type Recording =
  | { phase: 'idle' }
  | { phase: 'recording'; id: number; seconds: number }
  | { phase: 'finishing'; id: number }
  | { phase: 'ready'; id: number; clip: Blob }
  | { phase: 'failed'; id: number; message: string }
type Event =
  | { type: 'start'; id: number }
  | { type: 'tick'; id: number; seconds: number }
  | { type: 'stop'; id: number }
  | { type: 'finish'; id: number; clip: Blob }
  | { type: 'fail'; id: number; message: string }
  | { type: 'discard'; id: number }

export const maxSeconds = 60
const maxBytes = 16 * 1024 * 1024
export function recordingTransition(state: Recording, event: Event): Recording {
  if (state.phase === 'idle')
    return event.type === 'start' ? { phase: 'recording', id: event.id, seconds: 0 } : state
  if (state.id !== event.id) return state
  if (event.type === 'discard') return { phase: 'idle' }
  if (state.phase === 'ready' || state.phase === 'failed') return state
  const id = state.id
  if (event.type === 'fail') return { phase: 'failed', id, message: event.message }
  if (state.phase === 'recording') {
    if (event.type === 'stop') return { phase: 'finishing', id }
    if (event.type === 'tick' && event.seconds > state.seconds)
      return event.seconds >= maxSeconds
        ? { phase: 'finishing', id }
        : { ...state, seconds: event.seconds }
  } else if (event.type === 'finish') {
    if (!event.clip.size || event.clip.size > maxBytes)
      return { phase: 'failed', id, message: 'Empty or oversized recording. Try a shorter clip.' }
    return { phase: 'ready', id, clip: event.clip }
  }
  return state
}

// Only sample the already rendered, isolated preview. Never request screen or audio access.
export function recordPreview(image: HTMLImageElement, id: number, send: (event: Event) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d')
  if (!ctx || !image.complete || !canvas.width || !canvas.height)
    throw Error('Wait for the preview to load.')
  const mimeType = 'video/webm;codecs=vp8'
  if (!window.MediaRecorder?.isTypeSupported(mimeType) || !canvas.captureStream)
    throw Error('WebM recording requires Chromium.')
  const stream = canvas.captureStream(8)
  const chunks: Blob[] = []
  let bytes = 0
  let timer: number | undefined
  let encoder: 'capturing' | 'flushing' = 'capturing'
  let recorder: MediaRecorder
  function stopTracks() {
    window.clearInterval(timer)
    stream.getTracks().forEach((track) => track.stop())
  }
  function fail() {
    stopTracks()
    send({ type: 'fail', id, message: 'Recording interrupted. Try a shorter clip.' })
  }
  try {
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1200000 })
    recorder.ondataavailable = ({ data }) => {
      bytes += data.size
      if (bytes > maxBytes) fail()
      else chunks.push(data)
    }
    recorder.onerror = fail
    recorder.onstop = () => {
      if (encoder !== 'flushing') return fail()
      stopTracks()
      send({ type: 'finish', id, clip: new Blob(chunks, { type: 'video/webm' }) })
    }
    recorder.start(1000)
    const start = performance.now()
    const paint = () => {
      const seconds = Math.floor((performance.now() - start) / 1000)
      send({ type: 'tick', id, seconds })
      if (document.hidden || seconds >= maxSeconds) return
      if (image.complete && image.naturalWidth) ctx.drawImage(image, 0, 0)
    }
    paint()
    timer = window.setInterval(paint, 125)
  } catch {
    stopTracks()
    throw Error('Could not start WebM recording.')
  }
  return {
    stop() {
      encoder = 'flushing'
      window.clearInterval(timer)
      if (recorder.state !== 'inactive') recorder.stop()
    },
    dispose() {
      recorder.ondataavailable = null
      recorder.onstop = null
      recorder.onerror = null
      if (recorder.state !== 'inactive') recorder.stop()
      stopTracks()
    },
  }
}
