import { inspectRepair } from './repairProgress.ts'
import { channelFor, inspectPage } from './repairInbox.ts'
import { basename } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { branchDiscussion } from '../shared/branchDiscussion.ts'
import {
  quoteReply,
  repairInstructions,
  repairReplies,
  repairRequest,
  type Preparation,
} from '../shared/repairs.ts'
import { revisionOf } from './revisions.ts'
import type { workspaceRuntime } from './runtime.ts'
import type { discoverProjects } from './scopes.ts'

type Runtime = ReturnType<typeof workspaceRuntime>
export type RepairOptions = {
  scope: string
  runtime: Runtime
  scopes: Awaited<ReturnType<typeof discoverProjects>>
  context: (id: string) => Promise<Runtime>
  active: (id: string) => Runtime | undefined
  check: () => void
}

function checkDiscussion(input: Preparation, project: string, storage: Runtime['storage']) {
  const posts = storage.goalPosts()
  const link = branchDiscussion(project, input.topic, posts)
  if (link.phase !== 'linked' || link.root.id !== input.root)
    throw Error('The saved branch discussion changed. Reopen it from Team.')
  const available = new Map(repairReplies(posts, link.root).map((p) => [p.id, quoteReply(p)]))
  if (input.replies.some((r) => !isDeepStrictEqual(available.get(r.id), r)))
    throw Error('A selected reply changed. Reopen Team and review the selection.')
}

// Cross-journal handoff. Persist the checkout identity before writing the draft.
// An ambiguous draft save can then retry with the same ID, never another Git add.
export async function repairs(raw: unknown, options: RepairOptions) {
  const { scope, runtime, scopes, context, active, check } = options
  const request = repairRequest.parse(raw)
  const { storage } = runtime
  const project = 'local/' + basename(runtime.cwd)
  check()
  if (request.action === 'inbox') {
    if (request.project !== project) throw Error('Select the connected project to view fixes.')
    return inspectPage(options, project, request.before)
  }
  if (request.action === 'list') return storage.repairs(project, request.root)
  const { id, root } = request
  const saved = storage.repair(id)
  if (saved && (saved.project !== project || saved.root !== root)) throw Error('Unknown repair.')
  if (request.action === 'progress') {
    if (saved?.phase !== 'ready' || saved.target !== request.target || saved.target === scope)
      throw Error('Unknown repair.')
    const result = await inspectRepair(saved, scope, storage, scopes, active)
    check()
    return result
  }
  if (request.action === 'recover') {
    const input = saved?.phase === 'created' && storage.pendingRepair(id)
    if (!input) throw Error('This repair no longer has a pending brief. Refresh the thread.')
    checkDiscussion(input, project, storage)
    return input
  }
  if (request.action === 'open') {
    if (saved?.phase !== 'ready') throw Error('This repair is not ready.')
    const { choices } = await scopes.handle(scope, { action: 'list' })
    check()
    const target = choices.find((t) => t.id === saved.target)
    if (!target || target.branch !== saved.branch || target.locked || target.head !== saved.head)
      throw Error('The repair checkout changed. Inspect it in Projects & worktrees.')
    const progress = await inspectRepair(saved, scope, storage, scopes, active)
    check()
    if (
      request.channel &&
      (progress.phase === 'unavailable' ||
        channelFor(saved, storage.goalPosts()) !== request.channel)
    )
      throw Error('The fix or its source discussion changed. Refresh project fixes.')
    if (progress.phase === 'discarded')
      throw Error(
        'The repair draft was discarded. The worktree is still available in Projects & worktrees.',
      )
    return { target: target.id }
  }
  const digest = revisionOf(request)
  if (saved && saved.digest !== digest) throw Error('This repair ID belongs to a different brief.')
  if (saved?.phase === 'ready') return saved
  if (saved?.phase === 'creating')
    throw Error('Creation has not been confirmed. Check Projects & worktrees before retrying.')
  if (saved?.phase === 'failed')
    throw Error(
      'Worktree creation failed. Inspect Projects & worktrees before preparing another fix.',
    )
  const guard = () => {
    check()
    checkDiscussion(request, project, storage)
  }
  guard()
  const instructions = request.instructions
  if (instructions.length + repairInstructions(request).length > 16000)
    throw Error('Shorten the brief or include fewer replies to fit 16,000 characters.')
  const { branch, title, topic } = request
  let target: string
  if (saved?.phase === 'created') {
    target = saved.target
  } else {
    storage.reserveRepair({ id, project, root, branch, title, head: topic.head, digest }, request)
    try {
      target = (await scopes.createRepair(scope, branch, topic, guard)).id
    } catch (error) {
      check()
      storage.advanceRepair(id, 'creating', { phase: 'failed' })
      throw error
    }
    check()
    storage.advanceRepair(id, 'creating', { phase: 'created', target })
  }

  const destination = await context(target)
  const tree = await scopes.verifyRepair(scope, target, branch, topic, guard)
  guard()
  destination.check()
  if (tree.path !== destination.cwd) throw Error('Repair checkout changed.')
  const repo = 'local/' + basename(tree.path)
  // A pending save from an older release can already have an immutable
  // draft without an origin. Acknowledging it must not rewrite that draft.
  const previous = destination.storage.repairDraft(id)
  const origin =
    previous?.input?.repair && !previous.input.repair.origin
      ? {}
      : { origin: { workspace: scope, root, id } }
  destination.storage.goalDrafts(
    repo,
    {
      action: 'save',
      id,
      input: {
        repo,
        repair: { target, branch, topic, replies: request.replies, ...origin },
        title,
        instructions,
        checks: request.checks,
        write: true,
        reviewBuilders: true,
        budget: previous?.input?.budget ?? null,
      },
    },
    'repair',
  )
  return storage.advanceRepair(id, 'created', { phase: 'ready' })
}

export function assertRepairCheckout(
  repair: import('../shared/repairs.ts').RepairContext,
  scope: string,
  git: import('../shared/builderCheckout.ts').BuilderCheckout['git'],
) {
  if (repair.target !== scope || git?.branch !== repair.branch || git.commit !== repair.topic.head)
    throw Error(
      'The repair branch or commit changed. Return to the original repair checkout before continuing.',
    )
}
