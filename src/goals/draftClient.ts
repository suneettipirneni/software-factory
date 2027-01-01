import { draftInput, goalDraft, type DraftRequest } from '../../shared/goalDrafts.ts'
import { draftReceipts, type DraftChange } from './draftReceipts.ts'

// A receipt supplies a base for the next conditional write, even when
// we cannot verify that the draft is still current.
export class DraftRefreshError extends Error {
  readonly revision: string
  constructor(revision: string, cause: unknown) {
    super('Could not refresh drafts. The draft may have changed in another window. Retry here.', {
      cause,
    })
    this.revision = revision
  }
}

export function draftClient(
  root: string,
  workspace: string,
  send: (action: DraftRequest) => Promise<unknown>,
  dismiss?: (id: string) => void,
) {
  const receipts = draftReceipts()
  const channel =
    typeof BroadcastChannel === 'undefined'
      ? null
      : new BroadcastChannel('factory-goal-drafts:' + JSON.stringify([root, workspace]))
  let changes = 0
  let issued = 0
  let accepted = { read: 0, revisions: new Map<string, string>() }
  const confirmations = new Map<string, string>()
  const listeners = new Set<() => void>()
  function watchDrafts(refresh: () => void) {
    listeners.add(refresh)
    return () => {
      listeners.delete(refresh)
    }
  }

  function record(change: DraftChange) {
    if (!receipts.observe(change)) return false
    changes++
    confirmations.delete(change.id)
    dismiss?.(change.id)
    return true
  }
  channel?.addEventListener('message', ({ data }) => {
    if (data && typeof data.id === 'string' && record(data)) {
      for (const refresh of listeners) refresh()
    }
  })

  // A launch consumes its saved checkpoint just as a discard does.
  function consumeDraft(id: string) {
    if (record({ id })) channel?.postMessage({ id })
  }

  function dismissSuperseded(revisions: Map<string, string>) {
    for (const [id, revision] of confirmations) {
      if (revisions.get(id) === revision) continue
      confirmations.delete(id)
      dismiss?.(id)
    }
  }

  // Only accept list reads that did not cross a known change or a newer read.
  async function reconcile() {
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = changes
      const read = ++issued
      const rows = goalDraft.array().parse(await send({ action: 'list' }))
      if (before !== changes || read < accepted.read) continue
      if (rows.some((row) => !receipts.current(row.id, row.revision))) continue
      accepted = { read, revisions: new Map(rows.map((row) => [row.id, row.revision])) }
      // Focus/reconnect may be the first evidence of a missed notification.
      dismissSuperseded(accepted.revisions)
      return rows
    }
    throw Error('Drafts changed while loading. Refresh drafts to see the latest changes.')
  }

  async function goalDrafts(action: DraftRequest) {
    if (action.action === 'list') return reconcile()
    const rows = goalDraft.array().parse(await send(action))
    const saved = rows.find((row) => row.id === action.id)
    if (action.action === 'discard') {
      if (saved) throw Error('Could not confirm removal. Refresh drafts.')
      consumeDraft(action.id)
      return reconcile()
    }
    if (!saved) throw Error('Could not confirm the draft. Reopen Drafts.')
    const conflict = 'Draft changed in another window. Copy your edits and reopen Drafts.'
    const change = { id: action.id, previous: action.revision, revision: saved.revision }
    if (!receipts.current(action.id, saved.revision)) throw Error(conflict)
    // An empty list during a first save can predate the commit. Conversely,
    // the receipt can predate an edit whose broadcast never reached us.
    let latest
    try {
      latest = await reconcile()
    } catch (cause) {
      if (!receipts.current(action.id, saved.revision)) throw Error(conflict)
      if (JSON.stringify(saved.input) !== JSON.stringify(draftInput.parse(action.input)))
        throw Error('Draft receipt does not match. Reopen Drafts before continuing.')
      throw new DraftRefreshError(saved.revision, cause)
    }
    if (
      accepted.revisions.get(action.id) !== saved.revision ||
      !latest.some((row) => row.id === action.id && row.revision === saved.revision)
    )
      throw Error(conflict)
    if (!record(change)) throw Error(conflict)
    confirmations.set(action.id, saved.revision)
    channel?.postMessage(change)
    return latest
  }
  return { watchDrafts, consumeDraft, goalDrafts, close: () => channel?.close() }
}
