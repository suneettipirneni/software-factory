import { createHash } from 'node:crypto'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { stamp } from '../fileStamp.ts'
import { checkoutStatus, git } from '../workingTree.ts'

// Exclude upstream tracking counts. Fetching a remote branch does not
// change the code being tested. Include the entire local index, even gitlinks.
async function snapshot(cwd: string, check: () => void) {
  check()
  const { tree } = await checkoutStatus(cwd)
  if (!tree.repository) {
    if (
      await lstat(join(cwd, '.git')).catch((e) => {
        if (e.code !== 'ENOENT') throw e
      })
    )
      throw Error()
    const files: { path: string; scope: string; state: string }[] = []
    const walk = async (dir: string) => {
      check()
      for (const item of await readdir(join(cwd, dir), { withFileTypes: true })) {
        if (item.name === 'node_modules' || item.name === '.git') continue
        const path = join(dir, item.name)
        if (item.isDirectory()) await walk(path)
        else {
          if (!item.isFile() || files.length >= 4096) throw Error()
          const state = await stamp(cwd, path)
          if (!state) throw Error()
          files.push({ path, scope: 'local', state })
        }
      }
    }
    await walk('')
    const digest = createHash('sha256').update(JSON.stringify(files)).digest('hex')
    return { digest, tree: { repository: false as const, commit: undefined, files } }
  }
  const index = await git(
    cwd,
    ['--no-replace-objects', 'ls-files', '-v', '--stage', '-z'],
    8 * 1024 * 1024,
  )
  if (
    tree.omitted ||
    tree.files.length > 256 ||
    index
      .toString()
      .split('\0')
      .some((row) => row && !row.startsWith('H '))
  )
    throw Error()
  const hash = createHash('sha256')
    .update(index)
    .update(JSON.stringify([tree.branch, tree.commit]))
  let budget = 1024
  for (const { path, scope, status } of tree.files) {
    const parts = path.split('/')
    budget -= parts.length
    if (budget < 0 || parts.some((p) => !p || p === '.' || p === '..') || status === 'Conflict')
      throw Error()
    // Metadata protects untracked work without reading arbitrary local content.
    const state = await stamp(cwd, path)
    if (!state) throw Error()
    hash.update(JSON.stringify([path, scope, status, state]))
  }
  check()
  return { digest: hash.digest('hex'), tree }
}

export async function checkoutObservation(cwd: string, check: () => void) {
  const before = await snapshot(cwd, check)
  if ((await snapshot(cwd, check)).digest !== before.digest) throw Error()
  return before
}

export async function checkoutFingerprint(cwd: string, check: () => void) {
  return (await checkoutObservation(cwd, check)).digest
}
