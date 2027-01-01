import { feedbackSignal } from '../../shared/production/feedback.ts'
import type { Ticket } from '../../shared/production/contracts.ts'
import { stopRequest } from '../../shared/production/confirmation.ts'

// Only redirect a scoped conversation with a clear instruction. A question,
// an acknowledgement or a separate topic remains ordinary team chat.
export function direction(text: string, ticket?: Ticket) {
  if (!ticket?.conversational) return
  const running = ticket.phase === 'building' || ticket.phase === 'researching'
  const ready = ticket.phase === 'queued' && !!ticket.approval
  if (!running && !ready) return
  const request = text.trim()
  if (running && stopRequest(request)) return 'stop'
  if (!request || /\b(?:deploy|publish|merge|push to|send to|stop|cancel|pause)\b/i.test(request))
    return
  if (
    /^(?:(?:could|can|would) (?:you|we)|how about|what if we)\s+(?:also |instead |please )?(?:make|use|change|add|include|remove|update|keep|move|switch|fix|support)\b/i.test(
      request,
    ) ||
    /^(?:please )?fix .+ (?:too|as well)[.!]?$/i.test(request)
  )
    return 'ask'
  if (request.includes('?')) return
  if (feedbackSignal(request)) return 'ask'
  if (
    /^(?:(?:actually|instead|also|one more thing|on second thought)[, .!]+|please |let['’]s )*(?:make|use|change|update|revise|remove|replace|rename|switch|add|include|keep|show|hide|drop|skip|move|give|put|prefer|avoid|fix|don['’]t|do not|i want|i need|we need)\s+\S/i.test(
      request,
    )
  )
    return ready ? 'revise' : 'steer'
}
export function steeringTarget(ticket: Ticket) {
  return JSON.stringify([
    ticket.id,
    ticket.startRevision,
    ticket.approval?.commit,
    ticket.error,
    ticket.clarifications?.length,
  ])
}
