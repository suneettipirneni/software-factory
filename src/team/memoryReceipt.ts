import type { MemoryReceipt, TeamPost } from '../../shared/contracts.ts'
import type { Memory } from '../../shared/production/learning.ts'
import type { MemoryDecision } from '../../shared/production/memoryConversation.ts'

export function confirmedMemory(
  decision: Extract<MemoryDecision, { phase: 'save' | 'update' | 'forget' }>,
  notes: Memory[] | undefined,
): MemoryReceipt {
  const scope = decision.phase === 'forget' ? decision.original.scope : decision.note.scope
  const missing = { phase: 'unconfirmed', scope } as const
  if (!notes) return missing
  if (decision.phase !== 'save' && notes.some((n) => n.id === decision.original.id)) return missing
  if (decision.phase === 'forget') return { phase: 'removed', scope }
  const match = notes.find(
    (n) => n.scope === scope && n.kind === decision.note.kind && n.text === decision.note.text,
  )
  return match
    ? { phase: decision.phase === 'save' ? 'saved' : 'updated', scope, id: match.id }
    : missing
}

// A discussion checkpoint may have advanced while the local note was being written.
export function attachMemory(posts: TeamPost[], root: TeamPost, receipt: MemoryReceipt) {
  const matches = posts.filter((p) => p.repo === root.repo && p.id === root.id)
  const [current] = matches
  if (
    matches.length !== 1 ||
    current.author !== 'You' ||
    current.memoryReceipt ||
    current.body !== root.body ||
    current.channel !== root.channel ||
    current.parent !== root.parent ||
    current.created !== root.created
  )
    return posts
  return posts.map((p) => (p === current ? { ...p, memoryReceipt: receipt } : p))
}
