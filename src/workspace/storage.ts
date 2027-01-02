import { workspaceAddress, type Landing } from '../../shared/workspaceLanding.ts'
import { saveRecovery } from './saveRecovery.ts'
import { writeQueue } from './writeQueue.ts'
import { rootBinding } from '../../shared/scopes.ts'
import { recordItem, type LocalState, type RecordItem } from '../../shared/contracts.ts'
import { toast } from 'sonner'
export const connected = !!document.querySelector('meta[name=factory-server]')
const fragment = new URLSearchParams(connected ? location.hash.slice(1) : '')
export const restoringWorkspace = fragment.has('root') || fragment.has('workspace')
export const workspaceId = fragment.get('workspace') || 'root'
const landing = workspaceAddress(fragment)
export const teamLanding = landing?.phase === 'team'
export const treeLanding = landing?.phase === 'tree'
export const repairLanding = landing?.phase === 'repair' ? landing.repair : undefined
export const discussionLanding = landing?.phase === 'discussion' ? landing.discussion : undefined
for (const field of ['repair', 'discussion', 'fix', 'tree', 'team']) fragment.delete(field)
const binding = rootBinding(fragment.get('root'))
const baseHeaders = {
  'Content-Type': 'application/json',
  'X-Factory': '1',
  'X-Factory-Workspace': workspaceId,
}
export const headers = {
  ...baseHeaders,
  get 'X-Factory-Root'() {
    return binding.pin()
  },
}
function remember(id: string, landing?: Landing) {
  const next = new URLSearchParams(fragment)
  if (id === 'root') next.delete('workspace')
  else next.set('workspace', id)
  if (typeof landing === 'string') next.set('repair', landing)
  else if (landing && 'team' in landing) next.set('team', '1')
  else if (landing && 'tree' in landing) next.set('tree', landing.tree)
  else if (landing) {
    next.set('discussion', landing.root)
    next.set('fix', landing.id)
  }
  next.set('root', binding.pin())
  history.replaceState(history.state, '', location.pathname + location.search + '#' + next)
}
export async function switchWorkspace(
  id: string,
  current: () => boolean = () => true,
  landing?: Landing,
) {
  await flushWrites()
  // Looking up info can activate the destination runtime. A canceled switch
  // must stop before that request, even when source writes delayed it.
  if (!current()) return
  const check = await fetch('/api/info', {
    method: 'POST',
    headers: { ...headers, 'X-Factory-Workspace': id },
    body: '{}',
  })
  if (!check.ok) throw Error((await check.json()).error || 'Checkout unavailable')
  await flushWrites()
  if (!current()) return
  if (writes.unsaved()) throw Error('Another edit arrived. Retry the checkout switch.')
  remember(id, landing)
  location.reload()
}
const state: Record<string, unknown> = {}
export const recovery = saveRecovery((snapshot, revision) =>
  fetch('/api/state', {
    method: 'POST',
    headers: { ...headers, 'X-Factory-Revision': revision },
    body: JSON.stringify({ key: snapshot.key, value: snapshot.value }),
  }),
)
export async function request<T>(
  api: string,
  data: unknown = {},
  signal?: AbortSignal,
): Promise<T> {
  const launch = api === 'start' || api === 'resume'
  if (launch) await flushWrites()
  const response = await fetch('/api/' + api, {
    signal,
    method: 'POST',
    headers: launch ? { ...headers, 'X-Factory-Tasks': recovery.revision('tasks') } : headers,
    body: JSON.stringify(data),
  })
  if (!response.ok) throw Error((await response.json()).error || 'Local runner unavailable')
  return response.json()
}
// Startup metadata is never written back as part of the user's library.
export let starterOverview: string[] = []
export async function hydrate() {
  if (!connected) return
  await binding.bind(async () => {
    const response = await fetch('/api/info', { method: 'POST', headers: baseHeaders, body: '{}' })
    if (!response.ok) throw Error((await response.json()).error || 'Checkout unavailable')
    return response.json()
  })
  // Preserve a pinned destination through a transient journal read failure.
  // Consume its one-shot address only after successful hydration.
  if (!fragment.has('root')) remember(workspaceId)
  const { data, revisions, overview } = await readWorkspace(undefined, true)
  starterOverview = overview
  recovery.hydrate(data, revisions)
  Object.assign(state, data)
  if (treeLanding || teamLanding || landing?.phase === 'discussion' || landing?.phase === 'repair')
    remember(workspaceId)
}
async function readWorkspace(signal?: AbortSignal, includeOverview = false) {
  const response = await fetch('/api/state', {
    method: 'POST',
    headers: includeOverview ? { ...headers, 'X-Factory-Overview': '1' } : headers,
    body: '{}',
    signal,
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error || 'Could not read workspace state.')
  const overview: unknown = JSON.parse(response.headers.get('X-Factory-Overview') || '[]')
  return {
    data,
    overview: Array.isArray(overview)
      ? overview.filter((label): label is string => typeof label === 'string')
      : [],
    revisions: JSON.parse(response.headers.get('X-Factory-Revisions') || '{}'),
  }
}

// Refreshing references must never authorize a stale full-library write or
// quietly replace the agent or playbook selected in an open composer.
export async function refreshKnowledge(
  expected: RecordItem[],
  signal: AbortSignal,
  current: () => boolean,
  apply: (next: RecordItem[]) => void,
) {
  await flushWrites()
  const revision = recovery.revision('library')
  const { data, revisions } = await readWorkspace(signal)
  signal.throwIfAborted()
  if (
    !current() ||
    state.library !== expected ||
    recovery.revision('library') !== revision ||
    writes.pending().some((s) => s.key === 'library')
  )
    throw Error('The local library changed during refresh. Retry to compare versions.')
  const rows = recordItem.array()
  const next = rows.safeParse(data.library)
  if (!next.success || typeof revisions.library !== 'string' || !revisions.library)
    throw Error('Could not verify the saved library. Retry the refresh.')
  const other = (items: RecordItem[]) => JSON.stringify(items.filter((i) => i.kind !== 'Knowledge'))
  if (other(next.data) !== other(rows.parse(expected)))
    throw Error(
      'Agents, playbooks or automations also changed. Copy your brief before reloading Factory.',
    )
  recovery.hydrate({ library: next.data }, { library: revisions.library })
  state.library = next.data
  apply(next.data)
}
export function stored<T>(key: string, initial: T): T {
  if (connected) return (state[key] as T) ?? initial
  try {
    return JSON.parse(localStorage.getItem('factory.' + key) || 'null') ?? initial
  } catch {
    return initial
  }
}
const writes = writeQueue(
  (snapshot) => recovery.save(snapshot),
  (message, snapshot) => {
    if (recovery.conflicts().some((c) => c.snapshot === snapshot)) return
    toast.error(message, {
      action: {
        label: 'Retry',
        onClick: () => {
          saveStatus.retry(snapshot.key)
        },
      },
    })
  },
  guardUnsaved,
)
export const flushWrites = writes.flush
export const waitForPendingWrites = writes.drain
// A late conflict can belong to a superseded edit. Only the exact snapshot
// being reviewed must stay out of the ordinary retry path.
function conflicted(key: keyof LocalState, conflicts = recovery.conflicts()) {
  const pending = writes.pending().find((snapshot) => snapshot.key === key)
  return conflicts.some((c) => c.snapshot === pending)
}
export const saveStatus = {
  conflicted,
  subscribe: writes.subscribe,
  snapshot: writes.status,
  retry(key: keyof LocalState) {
    if (!conflicted(key)) writes.retry(key)
  },
}
export function unsavedChanges() {
  return Object.fromEntries(writes.pending().map((s) => [s.key, s.value]))
}
function preventUnload(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = true
}
function guardUnsaved(pending: boolean) {
  if (!connected) return
  if (pending) window.addEventListener('beforeunload', preventUnload)
  else window.removeEventListener('beforeunload', preventUnload)
}
export async function resolveChanges(
  conflicts: ReturnType<typeof recovery.conflicts>,
  merge: boolean,
) {
  await writes.drain()
  function check() {
    const pending = writes.pending()
    if (
      recovery.conflicts() !== conflicts ||
      pending.length !== conflicts.length ||
      conflicts.some((c) => !pending.includes(c.snapshot))
    ) {
      throw Error('Other changes arrived. Check the latest version before reloading.')
    }
  }
  check()
  if (merge) {
    for (const conflict of conflicts) {
      if (conflict.plan.phase !== 'mergeable') throw Error('Changes require manual review.')
      await recovery.save(
        { key: conflict.snapshot.key, value: conflict.plan.rows as LocalState[keyof LocalState] },
        conflict,
      )
      check()
    }
  }
  // Only the reviewed snapshots may be left behind. Any new enqueue
  // re-arms the listener, even if navigation never completes.
  guardUnsaved(false)
  try {
    location.reload()
  } catch (error) {
    guardUnsaved(writes.unsaved())
    throw error
  }
}
export function persist<K extends keyof LocalState>(
  key: K,
  value: LocalState[K],
  feedback?: 'inline',
) {
  if (!connected) {
    try {
      localStorage.setItem('factory.' + key, JSON.stringify(value))
    } catch {
      toast.error('Storage full')
    }
    return
  }
  state[key] = value
  writes.enqueue({ key, value, feedback })
}
