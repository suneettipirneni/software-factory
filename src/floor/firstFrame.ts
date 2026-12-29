// SwiftShader can block Chromium's compositor on readback for several seconds.
// Keep the loading surface visible until the GPU completes the first draw.
type FenceContext = Pick<
  WebGL2RenderingContext,
  | 'SYNC_GPU_COMMANDS_COMPLETE'
  | 'TIMEOUT_EXPIRED'
  | 'fenceSync'
  | 'deleteSync'
  | 'clientWaitSync'
  | 'flush'
>

export function waitForFirstFrame(
  gl: FenceContext,
  style: Pick<CSSStyleDeclaration, 'visibility'>,
  publish: () => void,
) {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  if (!fence) {
    publish()
    return
  }
  const visibility = style.visibility
  const deadline = performance.now() + 15000
  let phase: 'waiting' | 'published' | 'disposed' = 'waiting'
  style.visibility = 'hidden'
  gl.flush()
  let frame = requestAnimationFrame(poll)
  function finish(next: 'disposed' | 'published') {
    if (phase !== 'waiting') return
    phase = next
    cancelAnimationFrame(frame)
    gl.deleteSync(fence)
    style.visibility = visibility
    if (next === 'published') publish()
  }
  function poll() {
    if (phase !== 'waiting') return
    // A failed or hung fence falls back to the normal browser presentation path.
    if (performance.now() < deadline && gl.clientWaitSync(fence!, 0, 0) === gl.TIMEOUT_EXPIRED) {
      frame = requestAnimationFrame(poll)
    } else finish('published')
  }
  return () => finish('disposed')
}
