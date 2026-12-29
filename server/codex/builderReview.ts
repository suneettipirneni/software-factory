import { randomUUID } from 'node:crypto'
import type { BuilderDecision, BuilderProposal, Goal } from '../../shared/loops.ts'
import { goalTransition } from '../../shared/loops.ts'

export function proposeBuilder(goal: Goal, prompt: string, previous?: BuilderProposal): Goal {
  const status = previous ? goal.status : goalTransition(goal, 'propose')
  if (status !== 'paused') throw Error('This Builder is not ready for review.')
  const slot = goal.slot ?? 0
  const agent = goal.pipeline?.steps[slot]
  const proposal: BuilderProposal = {
    ...(previous ?? {
      cycle: goal.cycle,
      slot,
      from: goal.steps.at(-1)?.id,
      agent: agent?.name ?? 'Builder',
      access: goal.write ? 'workspace-write' : 'read-only',
      model: agent?.model,
      effort: agent?.effort ?? 'medium',
    }),
    id: randomUUID(),
    created: Date.now(),
    prompt,
  }
  return {
    ...goal,
    status,
    proposal,
    note: 'Review the proposed work before ' + proposal.agent + ' starts.',
  }
}

type Decision =
  | { action: 'approved'; job: string; checkout?: BuilderDecision['checkout'] }
  | { action: 'revised'; guidance: string }
  | { action: 'rejected' }
export function decideBuilder(goal: Goal, proposal: BuilderProposal, decision: Decision): Goal {
  const event =
    decision.action === 'approved' ? 'approve' : decision.action === 'revised' ? 'revise' : 'reject'
  const status = goalTransition(goal, event)
  if (
    !status ||
    goal.proposal?.id !== proposal.id ||
    (decision.action !== 'rejected' &&
      (proposal.from !== goal.steps.at(-1)?.id ||
        (!goal.write && proposal.access !== 'read-only'))) ||
    goal.decisions?.some((d) => d.proposal === proposal.id)
  )
    throw Error('This Builder proposal is no longer current. Refresh the goal.')
  const record: BuilderDecision = {
    proposal: proposal.id,
    at: Date.now(),
    agent: proposal.agent,
    cycle: proposal.cycle,
    slot: proposal.slot,
    ...decision,
  }
  return {
    ...goal,
    status,
    proposal: undefined,
    decisions: [...(goal.decisions ?? []), record],
    ...(decision.action === 'revised' ? { feedback: [...goal.feedback, decision.guidance] } : {}),
    ...(decision.action === 'rejected' ? { note: 'Builder proposal rejected. Goal stopped.' } : {}),
  }
}
