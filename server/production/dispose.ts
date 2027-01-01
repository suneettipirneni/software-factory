import { execFile } from 'node:child_process'
import { lstat, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const execute = promisify(execFile)

async function inspectRoot(folder: string) {
  try {
    return await lstat(folder)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

// Electron treats .asar files inside copied dependencies as directories.
// Keep that virtual filesystem out of cleanup without disabling it for the
// running app. Only the private root allocated by mkdtemp is disposable.
export async function disposeTrialFolder(folder: string) {
  if (!process.versions.electron || process.platform !== 'darwin') {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 })
    return
  }
  if (
    !/^factory-(trial|scratch)-[a-zA-Z0-9]{6}$/.test(basename(folder)) ||
    (await realpath(dirname(folder))) !== (await realpath(tmpdir()))
  )
    throw Error('Unexpected temporary checkout location.')

  // Node can still flush its compile cache while the worker is exiting.
  // Retry a nonzero rm exit only on the same directory, never a replacement.
  const original = await inspectRoot(folder)
  if (!original) return
  for (const wait of [0, 100, 300, 900, 1800]) {
    if (wait) await delay(wait)
    const current = await inspectRoot(folder)
    if (!current) return
    if (!current.isDirectory() || current.dev !== original.dev || current.ino !== original.ino)
      throw Error('The temporary workspace changed during cleanup.')
    try {
      await execute('/bin/rm', ['-rf', '--', folder], { timeout: 120000 })
      return
    } catch (error) {
      // Child-process errors carry stderr, which the comparison layer
      // otherwise classifies as a Git failure. Keep raw paths out of chat.
      if (!(error instanceof Error && 'code' in error && error.code === 1)) break
    }
  }
  if (await inspectRoot(folder))
    throw Error('Factory could not finish cleaning up the temporary workspace. Retry the session.')
}
