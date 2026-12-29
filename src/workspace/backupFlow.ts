import type { Backup, BackupReceipt, BackupRequest, BackupStatus } from '../../shared/backups.ts'

type Inventory = Extract<BackupStatus, { phase: 'ready' }>
type Write = Exclude<BackupRequest, { action: 'list' }>
type State = { receipt?: BackupReceipt } & (
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'memory' }
  | { phase: 'load-failed'; message: string }
  | { phase: 'ready'; inventory: Inventory; selected?: Backup }
  | { phase: 'saving' | 'writing'; request: Write }
  | { phase: 'save-failed' | 'uncertain'; request: Write; message: string }
)
type Action =
  { type: 'refresh' | 'retry' | 'dismiss' | 'create' } | { type: 'select' | 'recover'; id: string }

export function hasSpace(inventory: Inventory, needed: number) {
  return inventory.availableBytes >= inventory.reserveBytes + needed
}

// A checkout is bound for the lifetime of the page. Keep pending receipts and
// retry keys alive when the Workspace dialog closes during an operation.
export function backupFlow(api: {
  list: () => Promise<BackupStatus>
  flush: () => Promise<void>
  write: (request: Write) => Promise<BackupReceipt>
}) {
  let state: State = { phase: 'idle' }
  const listeners = new Set<() => void>()
  function publish(next: State) {
    state = next
    for (const listener of listeners) listener()
  }

  async function load(receipt?: BackupReceipt, preferredId?: string) {
    const loading: State = { phase: 'loading', receipt }
    publish(loading)
    try {
      const inventory = await api.list()
      if (state !== loading) return
      if (inventory.phase === 'memory') return publish({ phase: 'memory' })
      const selected = inventory.backups.find((b) => b.id === preferredId) ?? inventory.backups[0]
      publish({ phase: 'ready', inventory, selected, receipt })
    } catch (error) {
      if (state === loading) publish({ phase: 'load-failed', receipt, message: reason(error) })
    }
  }

  async function write(request: Write) {
    const receipt = state.receipt
    let pending: State = { phase: 'writing', request, receipt }
    try {
      if (request.action === 'create') {
        pending = { phase: 'saving', request, receipt }
        publish(pending)
        await api.flush()
        if (state !== pending) return
        pending = { phase: 'writing', request, receipt }
      }
      publish(pending)
      const result = await api.write(request)
      if (state !== pending) return
      const creating = request.action === 'create'
      if (
        result?.phase !== (creating ? 'created' : 'recovered') ||
        result.file?.id !== request.requestId ||
        !result.file.path
      )
        throw Error('The service returned an unexpected receipt.')
      return load(result, creating ? result.file.id : request.id)
    } catch (error) {
      if (state === pending)
        publish({
          phase: pending.phase === 'saving' ? 'save-failed' : 'uncertain',
          message: reason(error),
          request,
          receipt,
        })
    }
  }

  async function send(action: Action) {
    switch (state.phase) {
      case 'loading':
      case 'saving':
      case 'writing':
        return
      case 'save-failed':
      case 'uncertain':
        if (action.type === 'retry') return write(state.request)
        if (action.type === 'dismiss') return load(state.receipt)
        return
      case 'idle':
      case 'memory':
      case 'load-failed':
        if (action.type === 'refresh') return load(state.receipt)
        return
      case 'ready': {
        const { inventory, selected } = state
        if (action.type === 'refresh') return load(state.receipt, selected?.id)
        if (action.type === 'select') {
          const file = inventory.backups.find((b) => b.id === action.id)
          if (file) publish({ ...state, selected: file })
          return
        }
        if (inventory.busy) return
        if (action.type === 'create' && hasSpace(inventory, inventory.databaseBytes))
          return write({ action: 'create', requestId: crypto.randomUUID() })
        if (
          action.type === 'recover' &&
          selected?.id === action.id &&
          hasSpace(inventory, selected.bytes)
        )
          return write({ action: 'recover', id: selected.id, requestId: crypto.randomUUID() })
      }
    }
  }

  return {
    send,
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

function reason(error: unknown) {
  return error instanceof Error ? error.message : 'Local service unavailable.'
}
