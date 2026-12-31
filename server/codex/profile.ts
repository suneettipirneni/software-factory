import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { desktopCodex } from '../../shared/codexProfile.ts'
import { codexProfile } from './home.ts'

const execute = promisify(execFile)
export async function inspectProfile(cwd: string, binary: string) {
  const { env, id } = codexProfile(cwd)
  const launcher = desktopCodex.includes(binary) ? { launcher: binary } : {}
  try {
    await execute(binary, ['login', 'status'], {
      cwd,
      env,
      timeout: 4000,
      maxBuffer: 8192,
      killSignal: 'SIGKILL',
      windowsHide: true,
    })
    return { id, ...launcher, phase: 'signed-in' } as const
  } catch (error) {
    // Neither stream is safe to return. Some CLI versions include account details.
    const { code, stderr } = error as { code?: number; stderr?: string }
    if (code === 1 && typeof stderr === 'string' && /not logged in/i.test(stderr))
      return { id, ...launcher, phase: 'signed-out' } as const
    return { id, ...launcher, phase: 'unknown' } as const
  }
}

// The CLI owns OAuth and its loopback callback. Never forward its URL, codes,
// account details or diagnostics to a renderer. Only start on an explicit click.
export function profileLogin() {
  let active: AbortController | undefined
  async function start(
    cwd: string,
    binary: string,
    id: string,
    signal: AbortSignal,
    guard: () => void,
  ) {
    if (active) throw Error('Another sign-in is in progress.')
    const controller = new AbortController()
    active = controller
    const stop = AbortSignal.any([signal, controller.signal])
    function check() {
      stop.throwIfAborted()
      guard()
    }
    try {
      check()
      const before = await inspectProfile(cwd, binary)
      check()
      if (before.id !== id) throw Error('Checkout changed.')
      if (before.phase !== 'signed-out') return before
      const { env, id: current } = codexProfile(cwd)
      if (current !== id) throw Error('Checkout changed.')
      await execute(binary, ['login'], {
        cwd,
        env,
        signal: stop,
        // The CLI owns the browser callback. Leave time for MFA and
        // first-time onboarding instead of killing the listener mid-flow.
        timeout: 15 * 60 * 1000,
        killSignal: 'SIGKILL',
        maxBuffer: 65536,
        windowsHide: true,
      })
      check()
      const after = await inspectProfile(cwd, binary)
      check()
      if (after.id !== id) throw Error('Checkout changed.')
      return after
    } catch {
      throw Error('Could not finish sign-in. Recheck the Codex profile or use Terminal.')
    } finally {
      active = undefined
    }
  }
  return { start, cancel: () => active?.abort() }
}
