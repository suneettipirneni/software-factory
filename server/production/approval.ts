import { reviewPhase } from '../../shared/production/productReview.ts'
import { createHash } from 'node:crypto'
import { sharedPatch } from '../../shared/production/candidates.ts'
import { type ProductionState, type Ticket } from '../../shared/production/contracts.ts'
import { moveTicket } from '../../shared/production/workflow.ts'
import { acceptanceReport, testedChanges } from './acceptance.ts'
import { fastForwardApproval, requireHead, syntheticCommit } from './landerGit.ts'

export function eligibleForApproval(state: ProductionState, ticket: Ticket): boolean {
  const { landing } = state
  const [item] = landing.queue
  const { result } = ticket
  if (
    ticket.conversational !== true ||
    ticket.pendingBrowser ||
    ticket.audit ||
    ticket.budget ||
    ticket.phase !== 'queued' ||
    !state.tickets.includes(ticket) ||
    landing.phase !== 'idle' ||
    landing.queue.length !== 1 ||
    landing.active ||
    landing.tip ||
    landing.command ||
    (landing.branch && landing.branch !== ticket.approval?.branch) ||
    landing.pending.length ||
    landing.passed.length ||
    landing.base !== ticket.base ||
    item.audit ||
    item.budget ||
    item.id !== ticket.id ||
    item.title !== ticket.title ||
    item.base !== ticket.base ||
    item.verify !== ticket.verify
  )
    return false
  if (!result || !item.patch) return false
  const review = reviewPhase(ticket)
  if (review !== 'passed' && review !== 'absent') return false
  const changes = testedChanges(ticket, result)
  if (ticket.crew?.quality || ticket.acceptance || ticket.qaBrowser) {
    const parsed = acceptanceReport.safeParse(ticket.acceptance)
    return (
      parsed.success &&
      parsed.data.ready &&
      (!ticket.qaBrowser ||
        (!ticket.qaBrowser.live &&
          ticket.qaBrowser.candidate === parsed.data.candidate &&
          ticket.qaBrowser.verdict === 'passed' &&
          ticket.qaBrowser.actions > 0)) &&
      changes.some(
        (change) => change.candidate === parsed.data.candidate && change.patch === item.patch,
      )
    )
  }
  // Legacy approvals cannot resolve two distinct passing alternatives.
  if (ticket.acceptance || (result.verdict === 'tie' && !sharedPatch(result))) return false
  return changes.some((change) => change.patch === item.patch)
}

function eligible(state: ProductionState, ticket: Ticket) {
  if (!eligibleForApproval(state, ticket))
    throw Error('Only the verified winning change can be approved.')
  return state.landing.queue[0]
}

// Bind the approval to the exact evidence and request without putting private
// test output or conversation text into the commit message.
function scope(ticket: Ticket, branch: string) {
  const { id, base, claim, verify, models, result, goal, principle, clarifications } = ticket
  return createHash('sha256')
    .update(
      JSON.stringify([
        id,
        branch,
        base,
        claim,
        verify,
        models,
        result,
        goal,
        principle,
        clarifications,
        ...(ticket.boardIssue ? [ticket.boardIssue, ticket.boardSnapshot] : []),
        ...(ticket.qaBrowser ? [ticket.qaBrowser] : []),
        ...(ticket.productReview ? [ticket.productReview] : []),
        ...(ticket.acceptance ? [ticket.crew?.quality, ticket.acceptance] : []),
      ]),
    )
    .digest('hex')
}

export function prepareApproval(cwd: string, state: ProductionState, ticket: Ticket): void {
  const item = eligible(state, ticket)
  if (ticket.approval) throw Error('An approval is already pending.')
  const branch = requireHead(cwd, ticket.base, state.landing.branch)
  const commit = syntheticCommit(cwd, ticket.base, [item], scope(ticket, branch))
  requireHead(cwd, ticket.base, branch)
  ticket.approval = { commit, branch }
}

export function approve(cwd: string, state: ProductionState, ticket: Ticket, commit: string): void {
  const item = eligible(state, ticket)
  const approval = ticket.approval
  if (!approval || commit !== approval.commit || !approval.branch)
    throw Error('Stale approval. Refresh this change.')
  const { branch } = approval
  fastForwardApproval(cwd, item, branch, commit, scope(ticket, branch))
  moveTicket(ticket, 'land')
  ticket.handover = { commit, branch }
  delete ticket.approval
  state.landing = {
    ...state.landing,
    phase: 'landed',
    base: commit,
    branch,
    queue: [],
    command: null,
  }
  state.history.unshift({
    at: Date.now(),
    id: ticket.id,
    outcome: 'landed',
    message: 'Approved local fast-forward to ' + commit + ' · ' + ticket.title,
  })
}
