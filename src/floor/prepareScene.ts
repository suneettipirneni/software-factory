// A generation owns one queued frame. When a dialog covers the floor, suspend
// unfinished work without discarding the geometry or spinning a timer.
export function prepareScene<T>(
  parts: Generator<void, T>,
  compile: () => Promise<unknown>,
  publish: (result: T) => void,
  fail: (error: unknown) => void,
) {
  let phase: 'building' | 'compiling' | 'prepared' | 'failed' | 'disposed' = 'building'
  let paused = false
  let frame: number | undefined
  let next: (() => void) | undefined
  function schedule(work: () => void) {
    next = work
    if (paused) return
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
      if (paused) schedule(complete)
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
  return {
    setPaused(value: boolean) {
      if (phase === 'disposed' || value === paused) return
      paused = value
      if (paused && frame !== undefined) {
        cancelAnimationFrame(frame)
        frame = undefined
      }
      if (!paused && next) schedule(next)
    },
    cancel() {
      phase = 'disposed'
      if (frame !== undefined) cancelAnimationFrame(frame)
      next = undefined
      paused = false
    },
  }
}
