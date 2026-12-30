import { codexEnvironment } from './home.ts'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { RunnerStatus } from '../../shared/availability.ts'

const execute = promisify(execFile)
type State =
  | { phase: 'unchecked' }
  | { phase: 'checking'; pending: Promise<RunnerStatus> }
  | { phase: 'cached'; result: RunnerStatus }

function unavailable(reason: string): RunnerStatus {
  return { phase: 'unavailable', reason }
}

async function probe(cwd: string, binary: string): Promise<RunnerStatus> {
  try {
    const { stdout } = await execute(binary, ['--version'], {
      env: codexEnvironment(cwd),
      cwd,
      encoding: 'utf8',
      timeout: 3000,
      killSignal: 'SIGKILL',
      maxBuffer: 4096,
      windowsHide: true,
    })
    const version = stdout.trim()
    if (!version || version.length > 160 || /[\p{Cc}\p{Cf}]/u.test(version))
      return unavailable('Codex CLI returned an invalid version.')
    return { phase: 'ready', version }
  } catch (error) {
    // execFile errors can include paths, command arguments and raw stderr.
    const { code, killed } = error as NodeJS.ErrnoException & { killed?: boolean }
    if (code === 'ENOENT') return unavailable('Codex CLI not found. Check your PATH and workspace.')
    if (code === 'EACCES' || code === 'EPERM')
      return unavailable('Permission denied while starting Codex CLI.')
    if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
      return unavailable('Codex CLI version output exceeded the size limit.')
    if (killed) return unavailable('Codex CLI version check timed out.')
    if (typeof code === 'number') return unavailable('Codex CLI exited with code ' + code + '.')
    return unavailable('Could not start Codex CLI. Check your local installation.')
  }
}

// Refresh invalidates both cached failures and successes. Readers during a
// refresh always join that probe, so an older result cannot supersede it.
export function runnerAvailability(cwd: string, binary: string) {
  let state: State = { phase: 'unchecked' }
  function check(refresh = false): Promise<RunnerStatus> {
    if (state.phase === 'checking') return state.pending
    if (state.phase === 'cached' && !refresh) return Promise.resolve(state.result)
    const pending = probe(cwd, binary).then((result) => {
      state = { phase: 'cached', result }
      return result
    })
    state = { phase: 'checking', pending }
    return pending
  }
  return { check }
}
