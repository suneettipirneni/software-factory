import { createHash } from 'node:crypto'
import { stamp } from '../fileStamp.ts'
import { checkoutStatus, git } from '../workingTree.ts'

// Exclude upstream tracking counts. Fetching a remote branch does not
// change the code being tested. Include the entire local index, even gitlinks.
async function snapshot(cwd: string, check: () => void) {
  check()
  const [{ tree }, index] = await Promise.all([
    checkoutStatus(cwd),
    git(cwd, ['--no-replace-objects', 'ls-files', '-v', '--stage', '-z'], 8 * 1024 * 1024),
  ])
  if (
    !tree.repository ||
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
  return hash.digest('hex')
}

export async function checkoutFingerprint(cwd: string, check: () => void) {
  const before = await snapshot(cwd, check)
  if ((await snapshot(cwd, check)) !== before) throw Error()
  return before
}
