import { isDeepStrictEqual } from 'node:util'
import { basename } from 'node:path'
import { deliveryResult, type DeliveryRequest } from '../shared/repairDelivery.ts'
import { excludedFiles } from '../shared/repairChanges.ts'
import { approvedRepair } from './approvedRepair.ts'
import { repairReview } from './repairChanges.ts'
import { prepareDeliveryPatch } from './repairPatch.ts'
import type { RepairOptions } from './repairs.ts'

const unconfirmed =
  'Could not confirm delivery. Inspect Delivery history and Projects & worktrees before retrying.'

// A failed SQLite write may include its SQL and bound values. The UI needs
// recovery instructions and must never infer that a failed response undid Git.
function record(write: () => void) {
  try {
    write()
  } catch {
    throw Error(unconfirmed)
  }
}

export async function deliverRepair(
  input: DeliveryRequest,
  { scope, runtime, scopes, check }: Omit<RepairOptions, 'active' | 'context'>,
) {
  const { storage, cwd } = runtime
  const project = 'local/' + basename(cwd)
  const { id, revision, head } = input
  const changed =
    'The approval or checkout changed. Refresh the delivery record before trying again.'
  function approval() {
    check()
    const saved = approvedRepair(storage, project, scope, id, revision)
    if (saved.repair.topic.head !== head) throw Error(changed)
    return saved
  }
  const saved = approval()
  function current() {
    if (!isDeepStrictEqual(saved, approval())) throw Error(changed)
  }
  async function preview() {
    current()
    const review = await repairReview(cwd, saved.repair, check, saved.proof.selected)
    current()
    if (review.revision !== revision || (excludedFiles(review) > 0 && !saved.proof.acknowledged))
      throw Error(changed)
    if (!review.files.length && !review.additions.length)
      throw Error('There are no approved files to deliver.')
    return review
  }
  const prepared = await prepareDeliveryPatch(cwd, head, await preview())
  // Preflight can take time. Read the selection again immediately before
  // releasing any bytes or creating a checkout, and again before staging.
  async function revalidate() {
    await preview()
  }
  if (input.action === 'download') {
    await revalidate()
    return deliveryResult.parse({ ...input, patch: prepared.patch })
  }
  const { attempt, branch } = input
  // Journal each boundary before proceeding. On restart a pending row is
  // evidence of an uncertain outcome, never permission to repeat a write.
  record(() =>
    storage.reserveDelivery({
      attempt,
      branch,
      head,
      goal: id,
      source: scope,
      revision,
      expected: prepared.expected,
      count: prepared.paths.length,
    }),
  )
  try {
    const outcome = await scopes.deliver(scope, {
      head,
      branch,
      prepared,
      check: current,
      revalidate,
      created(target) {
        record(() => storage.advanceDelivery(attempt, { phase: 'created', target }))
      },
    })
    check()
    const result = deliveryResult.parse({
      action: 'stage',
      attempt,
      id,
      head,
      revision,
      ...outcome,
    })
    record(() => storage.advanceDelivery(attempt, { phase: outcome.result.phase }))
    return result
  } catch (error) {
    try {
      check()
      const row = storage.delivery(attempt)
      if (row?.phase === 'creating') storage.advanceDelivery(attempt, { phase: 'failed' })
      // If Git created a checkout but the final write failed, leave the
      // target recorded as unconfirmed. A live check can still inspect it.
    } catch {
      throw Error(unconfirmed)
    }
    throw error
  }
}
