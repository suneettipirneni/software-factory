import type { LocalState } from '../../shared/contracts.ts'
import type { Snapshot } from './writeQueue.ts'
import { planMerge } from './mergeRecords.ts'

type Key = keyof LocalState
type Conflict = {
  snapshot: Snapshot
  revision: string
  plan: ReturnType<typeof planMerge>
}

export function saveRecovery(send: (snapshot: Snapshot, revision: string) => Promise<Response>) {
  const versions = new Map<Key, string>()
  const base = new Map<Key, unknown>()
  const listeners = new Set<() => void>()
  let conflicts: Conflict[] = []
  function update(key: Key, next?: Conflict) {
    if (!next && !conflicts.some((c) => c.snapshot.key === key)) return
    conflicts = conflicts.filter((c) => c.snapshot.key !== key)
    if (next) conflicts.push(next)
    for (const listener of listeners) listener()
  }
  function hydrate(data: Partial<LocalState>, tags: Partial<Record<Key, string>>) {
    for (const key of Object.keys(data) as Key[]) {
      base.set(key, data[key])
      if (tags[key]) versions.set(key, tags[key])
    }
  }
  function revision(key: Key) {
    return versions.get(key) ?? 'missing'
  }
  async function save(snapshot: Snapshot, conflict?: Conflict) {
    const { key, value } = snapshot
    if (conflict && !conflicts.includes(conflict)) throw Error('Review the latest conflict first.')
    const response = await send(snapshot, conflict?.revision ?? revision(key))
    const result = await response.json()
    if (response.status === 409 && result.phase === 'conflict') {
      const original = conflict?.snapshot ?? snapshot
      update(key, {
        snapshot: original,
        revision: result.revision,
        plan: planMerge(key, base.get(key), original.value, result.current),
      })
      throw Error('A newer version is saved. Review the unsaved changes in this window.')
    }
    if (!response.ok) throw Error(result.error || 'Local runner unavailable')
    // The current React state still represents the pre-merge version. Never
    // authorize another full write from it, even if a new event races reload.
    if (conflict) return
    versions.set(key, result.revision)
    base.set(key, value)
    update(key)
  }
  return {
    hydrate,
    revision,
    save,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    conflicts: () => conflicts,
  }
}
