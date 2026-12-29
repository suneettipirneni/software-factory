import { lstat } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { realpathSync } from 'node:fs'
import type { BranchTopic } from '../shared/branchTopic.ts'
import { branchReview } from './branchReview.ts'
import { git } from './workingTree.ts'

export async function verifyTopic(path: string, topic: BranchTopic) {
  const { branch, head, base, tip, ancestor, paths } = topic
  const comparison = await branchReview(path, { action: 'compare', branch, head, base, tip })
  if (
    !('files' in comparison) ||
    comparison.ancestor !== ancestor ||
    paths.some((name) => !comparison.files.some((file) => file.path === name))
  )
    throw Error('The reviewed ancestor or selected paths changed. Compare the branch again.')
}

// Resolve existing ancestors before mkdir, including a symlink above Factory's
// storage root. Never put a repair checkout inside the source working tree.
export function outsideSource(source: string, target: string) {
  let parent = target
  while (true) {
    try {
      const root = realpathSync(parent)
      const rel = relative(source, resolve(root, relative(parent, target)))
      if (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
        throw Error('Choose worktree storage outside the source checkout.')
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || dirname(parent) === parent)
        throw error
      parent = dirname(parent)
    }
  }
}

export async function checkRepairConfig(path: string) {
  const config = await git(
    path,
    ['config', '--includes', '--list', '--name-only', '-z'],
    128 * 1024,
  )
  // Conditional includes can activate a previously invisible filter on the
  // new branch or in the new Git directory during worktree add.
  if (
    config
      .toString()
      .split('\0')
      .some(
        (key) =>
          /^filter\..*\.(clean|smudge|process)$/i.test(key) || /^includeif\..*\.path$/i.test(key),
      )
  )
    throw Error(
      'External filters or conditional Git configuration prevent an isolated repair checkout.',
    )
}

export async function verifyRepairFiles(
  path: string,
  branch: string,
  head: string,
  phase: 'clean' | 'staged' = 'clean',
) {
  await checkRepairConfig(path)
  const [state, tracked, admin] = await Promise.all([
    git(path, [
      '--no-replace-objects',
      'status',
      '--porcelain=v2',
      '--branch',
      '-z',
      '--untracked-files=all',
      '--ignored=matching',
      '--ignore-submodules=none',
      '--no-renames',
    ]),
    git(path, ['--no-replace-objects', 'ls-files', '-v', '-z']),
    git(path, ['rev-parse', '--absolute-git-dir']),
  ])
  const rows = state.toString().split('\0')
  if (
    !rows.includes('# branch.oid ' + head) ||
    !rows.includes('# branch.head ' + branch) ||
    // Exact staged paths and blobs are checked by stageTransfer. Only
    // ordinary index-only records are admissible during that final check.
    rows.some(
      (row) =>
        row && !row.startsWith('# ') && !(phase === 'staged' && /^1 [AMD]\. N\.\.\. /.test(row)),
    ) ||
    tracked
      .toString()
      .split('\0')
      .some((row) => row && !row.startsWith('H '))
  )
    throw Error(
      'Repair checkout must be clean and on the requested branch with no ignored or hidden changes.',
    )
  const dir = admin.toString().replace(/\n$/, '')
  for (const file of ['locked', 'index.lock', 'HEAD.lock']) {
    const lock = await lstat(resolve(dir, file)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw Error('Cannot verify repair checkout locks.')
    })
    if (lock) throw Error('The repair checkout is locked.')
  }
}
