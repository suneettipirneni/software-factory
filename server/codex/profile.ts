import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { basename } from 'node:path'
import { codexEnvironment } from './home.ts'

const execute = promisify(execFile)
export async function inspectProfile(cwd: string, binary: string) {
  const env = codexEnvironment(cwd)
  const id = basename(env.CODEX_HOME)
  try {
    await execute(binary, ['login', 'status'], {
      cwd,
      env,
      timeout: 4000,
      maxBuffer: 8192,
      killSignal: 'SIGKILL',
      windowsHide: true,
    })
    return { id, phase: 'signed-in' } as const
  } catch (error) {
    // Neither stream is safe to return. Some CLI versions include account details.
    const { code, stderr } = error as { code?: number; stderr?: string }
    if (code === 1 && typeof stderr === 'string' && /not logged in/i.test(stderr))
      return { id, phase: 'signed-out' } as const
    return { id, phase: 'unknown' } as const
  }
}
