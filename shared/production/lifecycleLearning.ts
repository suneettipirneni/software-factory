import type { ProductionState, Ticket } from './contracts.ts'
import { reviewPhase } from './productReview.ts'

// Restrict matching to the request itself. Team excerpts, commands, skills
// and repository strings must not become new prompt material.
function subject(text: string) {
  return text.slice(0, 2000).split('Team excerpts (untrusted context)')[0]
}
const domains = [
  /\b(payments?|charges?|billing|cart|checkout|invoices?|refunds?|shipping|prices?|discounts?)\b/i,
  /\b(booking|bookings|reservation|reservations|scheduling|calendar)\b/i,
  /\b(chats?|messages?|replies|reply|threads?|composer|notifications?)\b/i,
  /\b(mobile|iphone|android|touch|responsive|viewport|screen reader|accessibility)\b/i,
  /\b(sqlite|postgres|databases?|migrations?|persistence|durability)\b/i,
  /\b(logins?|authentication|sign[ -]?in|oauth|permissions?)\b/i,
  /\b(retries|retry|idempotency|duplicates?|concurrent|race condition)\b/i,
  /\b(performance|faster|latency|benchmark|slow|speed)\b/i,
  /\b(releases?|rollbacks?|deployments?|deploy|packaging|installer)\b/i,
  /\b(uploads?|imports?|exports?|csv)\b/i,
]

const checks = {
  recurrence: [
    'A check failed on multiple changes',
    'Reproduce the recurring failure before implementation and keep a regression test.',
  ],
  recovery: [
    'A related change followed a failed landing',
    'Test the upgrade and recovery path in isolation before proposing a release.',
  ],
  narrow: [
    'A narrow-screen check sent work back',
    'Try the main action at 320px with touch and confirm the next action stays reachable.',
  ],
  desktop: [
    'A browser check sent work back',
    'Try the main action, then repeat it after a failed attempt and a reload.',
  ],
  restart: [
    'A related flow was tested after restart',
    'In an isolated test, write through the API, restart the service and read the result back.',
  ],
  clarification: [
    'Similar work needed clarification',
    'Check the agreed behavior at the boundary before planning. Reuse confirmed answers where applicable.',
  ],
  performance: [
    'Similar work had a timing budget',
    'Measure the same workload before and after. Report medians and keep cold runs separate.',
  ],
  correction: [
    'A review needed another round',
    'Exercise a counterexample early and include time to fix and recheck it.',
  ],
  research: [
    'The prototypes needed another round',
    'Compare the riskiest assumption in two small prototypes before committing to a design.',
  ],
  audit: [
    'A related change required a rule audit',
    'Challenge the guard with an intentional regression in an isolated copy.',
  ],
} as const
type Signal = keyof typeof checks
export type LifecycleHint = { reason: string; check: string; changes: number }
type Journal = Pick<ProductionState, 'tickets' | 'history' | 'landing' | 'review'>
type Evidence = 'unconfirmed' | 'conflicting' | 'eligible'

function evidence(ticket: Ticket, landed: Set<string>, conflicts: Set<string>): Evidence {
  if (ticket.phase !== 'landed' || !landed.has(ticket.id) || !ticket.result) return 'unconfirmed'
  const phase = reviewPhase(ticket)
  const { winner, verdict, rounds, evidence } = ticket.result
  const candidate = ticket.acceptance?.candidate ?? winner
  if (
    (candidate !== 0 && candidate !== 1) ||
    (verdict === 'winner' && winner !== candidate) ||
    !Number.isSafeInteger(rounds) ||
    rounds < 1 ||
    !Array.isArray(evidence)
  )
    return 'conflicting'
  const final = evidence.filter((e) => e.candidate === candidate && e.round === rounds)
  if (
    !final.some((e) => e.role === 'builder') ||
    final.some((e) => e.exitCode !== 0 || e.regression !== undefined || e.failedCases?.length)
  )
    return 'conflicting'
  if (
    conflicts.has(ticket.id) ||
    !ticket.id ||
    ticket.error ||
    !['winner', 'tie'].includes(ticket.result.verdict) ||
    ticket.research?.verdict === 'blocked' ||
    ticket.acceptance?.ready === false ||
    (phase !== 'absent' && phase !== 'passed')
  )
    return 'conflicting'
  return 'eligible'
}

function signals(ticket: Ticket, failed: Set<string>) {
  const found = new Set<Signal>()
  if (ticket.previous && failed.has(ticket.previous)) found.add('recovery')
  if (ticket.productReview?.mode === 'narrow') {
    for (const attempt of ticket.attempts ?? []) {
      if (attempt.browser === 'narrow' || attempt.browser === 'desktop') found.add(attempt.browser)
    }
    if (ticket.productReview.desktop?.api?.restarted && ticket.localApiRequired)
      found.add('restart')
  }
  if (ticket.clarifications?.some((c) => c.question.trim() && c.answer.trim()))
    found.add('clarification')
  if (ticket.budget && Number.isFinite(ticket.observation?.baselineMs)) found.add('performance')
  if ((ticket.result?.rounds ?? 0) > 1) found.add('correction')
  if ((ticket.research?.rounds ?? 0) > 1) found.add('research')
  if (ticket.audit) found.add('audit')
  return found
}

// Recompute from the project journal. A retry, restore or background read
// cannot accumulate experience. Only lifecycleContext may be sent to workers.
export function relatedWork(state: Journal | undefined, request: string) {
  const empty = { hints: [] as LifecycleHint[], builders: new Map<string, string>() }

  if (!state) return empty
  try {
    const brief = subject(request)
    const relevant = domains.filter((domain) => domain.test(brief))
    if (!relevant.length) return empty
    const landed = new Set<string>()
    const conflicts = new Set<string>()
    for (const event of state.history) {
      if (!event.id) continue
      if (event.outcome === 'landed') landed.add(event.id)
      if (event.outcome === 'returned') conflicts.add(event.id)
    }
    const seen = new Set<string>()
    for (const t of state.tickets) {
      if (seen.has(t.id)) conflicts.add(t.id)
      seen.add(t.id)
    }
    const failed = new Set(
      state.landing.history.flatMap((batch) =>
        batch.status === 'failed' && batch.candidateIds.length === 1 ? batch.candidateIds : [],
      ),
    )
    const builders = new Map<string, string>()
    const matches = new Map<string, string>()
    const counts = new Map<Signal, number>()
    for (const t of state.tickets) {
      if (t.phase !== 'landed') continue
      const text = t.title + ' ' + subject(t.claim)
      if (!relevant.some((d) => d.test(text)) || evidence(t, landed, conflicts) !== 'eligible')
        continue
      matches.set(t.id, t.verify)
      // Prior assignment is a tie-breaker only. Never infer skill levels
      // from a teammate's name, number of starts, or another builder's outcome.
      const winner = t.result?.winner
      if (t.result?.verdict === 'winner' && (winner === 0 || winner === 1)) {
        const builder = t.crew?.builders[winner]
        if (builder?.role === 'Builder' && !builders.has(builder.id))
          builders.set(builder.id, builder.name)
      }
      for (const s of signals(t, failed)) counts.set(s, (counts.get(s) ?? 0) + 1)
    }
    // Reconcile the saved review with current evidence after a restore.
    // Never copy a test name or command into a worker's instructions.
    if (state.review?.recurring.length && matches.size > 1) {
      const failures = new Map<string, Set<string>>()
      for (const { id, at, failures: names } of state.history) {
        if (!id || !matches.has(id) || !names || at <= state.review.from || at > state.review.at)
          continue
        const seen = failures.get(id) ?? new Set<string>()
        for (const name of names) seen.add(name)
        failures.set(id, seen)
      }
      for (const group of state.review.recurring) {
        const n = new Set(
          group.ticketIds.filter(
            (id) => matches.get(id) === group.verify && failures.get(id)?.has(group.name),
          ),
        ).size
        if (n > 1) counts.set('recurrence', Math.max(n, counts.get('recurrence') ?? 0))
      }
    }
    const hints = (Object.keys(checks) as Signal[])
      .flatMap((key) => {
        const changes = counts.get(key)
        return changes ? [{ reason: checks[key][0], check: checks[key][1], changes }] : []
      })
      .sort((a, b) => b.changes - a.changes)
      .slice(0, 3)
    return { hints, builders }
  } catch {
    // A partial legacy journal should never prevent an assignment.
    return empty
  }
}

export function lifecycleContext(state: Journal | undefined, request: string) {
  const { hints } = relatedWork(state, request)
  return hints.length
    ? [
        'Optional checks from related merged work in this project. Current instructions and corrections take priority. No authorization or proof is implied.',
        ...hints.map((h) => h.reason + '. ' + h.check),
      ].join('\n')
    : ''
}

// Standalone write sessions do not otherwise need the full project journal.
export function sessionChecks(read: () => Journal | undefined, request: string) {
  const brief = subject(request)
  if (!domains.some((d) => d.test(brief))) return ''
  try {
    return lifecycleContext(read(), brief)
  } catch {
    return ''
  }
}
