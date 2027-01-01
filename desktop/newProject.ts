import { mkdir, realpath, lstat, rmdir } from 'node:fs/promises'
import { lstatSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { firstCommit } from '../server/production/initialize.ts'

// A save panel supplies a location, never permission to replace an existing file.
// Refuse collisions, aliases and nested repositories before opening the workspace.
export async function createProject(path: string) {
  const parent = await realpath(dirname(path))
  const name = basename(path).trim()
  if (!name || name.startsWith('.') || /[\p{C}]/u.test(name))
    throw Error('Choose a visible project name.')
  const target = join(parent, name)
  try {
    await mkdir(target, { mode: 0o700 })
  } catch (error) {
    throw Error(
      (error as NodeJS.ErrnoException).code === 'EEXIST'
        ? 'That name is already in use. Choose a new name or open the existing project.'
        : 'Choose a location where Factory can create a folder.',
    )
  }
  const directory = await lstat(target, { bigint: true })
  const guard = () => {
    const now = lstatSync(target, { bigint: true, throwIfNoEntry: false })
    if (!now?.isDirectory() || now.dev !== directory.dev || now.ino !== directory.ino)
      throw Error('The new folder changed while it was opening.')
  }
  try {
    const preview = await firstCommit(target, guard)
    if (preview.phase !== 'preview' || preview.files.length || preview.skipped)
      throw Error('Files appeared in the new folder. Open it to review them first.')
    await firstCommit(target, guard, { tree: preview.tree, installed: guard })
    return target
  } catch (error) {
    // A concurrent file or a newly installed repository must survive failure.
    try {
      guard()
      await rmdir(target)
    } catch {}
    throw error
  }
}
