import { goalTransition } from '../shared/loops.ts'
import { basename } from 'node:path'
import { branchDiscussion } from '../shared/branchDiscussion.ts'
import { projectRepair, type RepairProgress } from '../shared/repairProgress.ts'
import type { RepairReceipt } from '../shared/repairReceipt.ts'
import { readRepairJournal } from './db/repairReader.ts'
import type { workspaceRuntime } from './runtime.ts'
import { identity, type discoverProjects } from './scopes.ts'
import { git } from './workingTree.ts'

type Runtime = ReturnType<typeof workspaceRuntime>

// Never start a dormant runtime just to display a badge. Opening one also
// runs recovery, scheduler ticks and migrations in the other checkout.
export async function readLinkedRepair(
  receipt: RepairReceipt,
  source: string,
  storage: Runtime['storage'],
  scopes: Awaited<ReturnType<typeof discoverProjects>>,
  active: (id: string) => Runtime | undefined,
) {
  function unavailable(): never {
    throw Error('Repair unavailable.')
  }
  if (receipt.phase !== 'ready') return unavailable()
  const { id, root, project, target, digest } = receipt

  const checkout = await scopes.checkout(target)
  const [branch, head] = await Promise.all([
    git(checkout.path, ['symbolic-ref', '--quiet', 'HEAD']),
    git(checkout.path, ['--no-replace-objects', 'rev-parse', '--verify', 'HEAD^{commit}']),
  ])
  if (
    branch.toString() !== 'refs/heads/' + receipt.branch + '\n' ||
    head.toString().trim() !== receipt.head
  )
    return unavailable()
  // A caller checking the delivery can repeat the synchronous ownership and
  // journal checks after the last Git await without starting another scan.
  function checkpoint() {
    const posts = storage.goalPosts()
    const topic = posts.find((p) => p.id === root)?.branch
    if (!topic || branchDiscussion(project, topic, posts).phase !== 'linked') return unavailable()
    const current = storage.repair(id)
    if (current?.phase !== 'ready' || current.target !== target || current.digest !== digest)
      return unavailable()
    if (identity(checkout.path) !== checkout.key) return unavailable()
    const live = active(target)
    if (live && live.cwd !== checkout.path) return unavailable()
    live?.check()
    const journal = live ? live.storage.repairJournal(id) : readRepairJournal(target, checkout, id)
    const context = journal.draft?.input?.repair ?? journal.goals[0]?.repair
    if (
      context?.origin &&
      (context.origin.id !== id ||
        context.origin.workspace !== source ||
        context.origin.root !== root)
    )
      return unavailable()

    live?.check()
    if (identity(checkout.path) !== checkout.key) return unavailable()

    return { repo: 'local/' + basename(checkout.path), topic, journal, live }
  }
  return checkpoint
}

export async function inspectRepair(
  receipt: RepairReceipt,
  source: string,
  storage: Runtime['storage'],
  scopes: Awaited<ReturnType<typeof discoverProjects>>,
  active: (id: string) => Runtime | undefined,
): Promise<RepairProgress> {
  const unavailable = { phase: 'unavailable' } as const
  if (receipt.phase !== 'ready') return unavailable
  try {
    const checkpoint = await readLinkedRepair(receipt, source, storage, scopes, active)
    const { repo, topic, journal, live } = checkpoint()
    const result = projectRepair(receipt, repo, topic, journal)
    // A dormant checkpoint cannot certify an active worker. Mirror the
    // loop's restart eligibility, without trying to recover it on read.
    if (
      !live &&
      result.phase !== 'unavailable' &&
      journal.goals.length === 1 &&
      goalTransition(journal.goals[0], 'restart')
    )
      return { ...result, phase: 'interrupted' }
    return result
  } catch {
    // Other journals may include private paths or SQLite values in errors.
    return unavailable
  }
}
