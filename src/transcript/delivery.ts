import { sessionCode } from '../../shared/sessionCode.ts'
import type { Task } from '../tasks/types'
import type { Goal } from '../../shared/loops'
import { goalBlocker } from '../../shared/approval.ts'

// Delivery threads live on the final review. Keep patch order stable across
// replays even when individual handoffs arrive out of order.
export function deliveryState(task: Task, tasks: Task[], goals: Goal[]) {
  const blocked = goalBlocker(task, goals)
  const goal = task.goal ? goals.find((g) => g.id === task.goal) : undefined
  const final = goal?.steps.at(-1)
  if (
    !goal ||
    !final ||
    final.id !== task.id ||
    final.job !== task.job ||
    final.role !== 'Reviewer'
  )
    return { task, blocked }
  const entries = []
  for (const step of goal.steps) {
    const verifier = step.role === 'Tester' && step.cycle === final.cycle
    if (step.role !== 'Builder' && !verifier) continue
    const source = tasks.find((t) => t.job === step.job && t.id === step.id)
    if (!source || source.following)
      return {
        task,
        blocked: blocked || (verifier ? 'Loading Tester evidence…' : 'Loading Builder changes…'),
      }
    if (verifier) continue
    entries.push(
      ...source.entries
        .filter((e) => e.kind === 'diff')
        .map((e) => ({
          ...e,
          origin:
            sessionCode(step.id) + ' · ' + (step.agent || step.role) + ' · Cycle ' + step.cycle,
        })),
    )
  }
  return { task: { ...task, entries: [...task.entries, ...entries] }, blocked }
}
export function pendingVerification(t: Task) {
  if (
    t.source !== 'Codex' ||
    t.goal ||
    t.following ||
    t.stage !== 'Review' ||
    t.outcome !== 'completed' ||
    t.decision === 'Approved' ||
    t.decision === 'Requeued'
  )
    return
  const last = t.entries.at(-1)
  if (t.entries.length > (t.base ?? 0) && last?.kind === 'status') return last.verificationGap
}

export function reviewHint(t: Task) {
  if (t.following) return 'Still running'
  if (t.outcome && t.outcome !== 'completed') return 'Inspect the interrupted run'
  if (t.comments?.some((c) => c.replyDraft?.trim())) return 'Finish draft replies'
  const count = t.comments?.filter((c) => !c.resolved).length || 0
  if (count) return count + ' unresolved ' + (count === 1 ? 'thread' : 'threads')
  if (pendingVerification(t)) return 'Verification needed'
  if (
    !t.failureNote?.trim() &&
    t.entries.slice(t.base || 0).some((e) => e.toolState === 'output-error')
  )
    return 'Inspect failed commands'
  if (!t.acceptance?.length) return 'Define acceptance checks'
  if (t.acceptance.some((c) => !c.done)) return 'Verify remaining checks'
  if (!t.evidence?.trim()) return 'Attach verification evidence'
  return 'Review evidence and decide'
}

// Respect the order captured when opening the filtered inbox, even after an
// approval removes a row. Never fall back to an unrelated project or goal turn.
export function nextReview(task: Task, tasks: Task[], goals: Goal[], queue?: number[]) {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const ids = queue ?? tasks.filter((t) => t.repo === task.repo).map((t) => t.id)
  const at = ids.indexOf(task.id)
  if (at < 0) return
  for (let offset = 1; offset < ids.length; offset++) {
    const candidate = byId.get(ids[(at + offset) % ids.length])
    if (
      !candidate ||
      candidate.side ||
      candidate.stage !== 'Review' ||
      candidate.following ||
      candidate.decision
    )
      continue
    if (candidate.snooze && candidate.snooze > Date.now()) continue
    if (!goalBlocker(candidate, goals)) return candidate
  }
}

// Changes records every patch event, including previous turns and Builder
// handoffs. Only the current turn can supply fresh command results.
export function reviewScope(task: Task) {
  const latest = task.entries.slice(task.base ?? 0)
  const files = new Set(task.entries.filter((e) => e.kind === 'diff').map((e) => e.text))
  const tools = latest.filter((e) => e.kind === 'tool')
  const resumed = (task.base ?? 0) > 1
  return { latest, files, tools, resumed }
}

export function reviewPath(path: string) {
  return /^(?:[a-z]:)?[\\/]/i.test(path) ? path.split(/[\\/]/).at(-1) || path : path
}

export function reviewDecision(task: Task, failed: number, waiting: number[], goalBlock?: string) {
  if (task.stage === 'Done') return { phase: 'recorded' } as const
  if (task.stage !== 'Review' || task.following) return { phase: 'working' } as const
  const block = (
    message: string,
    target?: 'transcript' | 'failure' | 'comments' | 'check' | 'remaining' | 'proof',
  ) => ({ phase: 'blocked', message, target }) as const
  if (goalBlock) return block(goalBlock)
  if (waiting.length)
    return block('Waiting for approval of ' + waiting.map((id) => sessionCode(id)).join(', ') + '.')
  if (task.outcome && task.outcome !== 'completed')
    return block('This turn has no completed delivery.', 'transcript')
  if (failed && !task.failureNote?.trim())
    return block('Explain failed commands before approval.', 'failure')
  if (task.comments?.some((c) => c.replyDraft?.trim()))
    return block('Post or discard draft replies before approval.', 'comments')
  if (task.comments?.some((c) => !c.resolved))
    return block('Resolve open comments to approve.', 'comments')
  if (!task.acceptance?.length) return block('Add a check to approve.', 'check')
  if (task.acceptance.some((c) => !c.done))
    return block('Verify the remaining checks.', 'remaining')
  if (!task.evidence?.trim()) return block('Include evidence to approve.', 'proof')
  return { phase: 'ready' } as const
}
