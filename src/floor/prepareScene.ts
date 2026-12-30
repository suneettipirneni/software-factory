// A generation owns one queued frame. When a dialog covers the floor, suspend
// unfinished work without discarding the geometry or spinning a timer.
export function prepareScene<T>(
  parts: Generator<void, T>,
  compile: () => Promise<unknown>,
  publish: (result: T) => void,
  fail: (error: unknown) => void,
) {
  let phase: 'building' | 'compiling' | 'prepared' | 'failed' | 'disposed' = 'building'
  let visibility: 'visible' | 'covered' | 'resuming' = 'visible'
  let timer: ReturnType<typeof setTimeout> | undefined
  let frame: number | undefined
  let next: (() => void) | undefined
  function schedule(work: () => void) {
    next = work
    if (visibility !== 'visible') return
    frame = requestAnimationFrame(() => {
      frame = undefined
      next = undefined
      if (phase !== 'disposed') work()
    })
  }
  function failed(error: unknown) {
    if (phase === 'disposed') return
    phase = 'failed'
    fail(error)
  }
  async function prepare(result: T) {
    if (phase !== 'building') return
    phase = 'compiling'
    try {
      await compile()
      // A submitted shader compile cannot be revoked. Hold publication until
      // the dialog closes, or drop it entirely if the skin has been replaced.
      function complete() {
        if (phase !== 'compiling') return
        phase = 'prepared'
        publish(result)
      }
      if (visibility !== 'visible') schedule(complete)
      else complete()
    } catch (error) {
      failed(error)
    }
  }
  function build() {
    if (phase !== 'building') return
    try {
      const until = performance.now() + 6
      do {
        const step = parts.next()
        if (step.done) {
          schedule(() => void prepare(step.value))
          return
        }
      } while (performance.now() < until)
      schedule(build)
    } catch (error) {
      failed(error)
    }
  }
  schedule(build)
  function resume() {
    visibility = 'visible'
    if (next) schedule(next)
  }
  return {
    setPaused(covered: boolean, resumeDelay = 0) {
      if (phase !== 'building' && phase !== 'compiling') return
      if (covered) {
        clearTimeout(timer)
        visibility = 'covered'
        if (frame !== undefined) cancelAnimationFrame(frame)
        frame = undefined
      } else if (visibility === 'covered') {
        if (!resumeDelay) return resume()
        visibility = 'resuming'
        timer = setTimeout(() => {
          if (phase !== 'disposed' && visibility === 'resuming') resume()
        }, resumeDelay)
      }
    },
    cancel() {
      phase = 'disposed'
      clearTimeout(timer)
      if (frame !== undefined) cancelAnimationFrame(frame)
      next = undefined
    },
  }
}
