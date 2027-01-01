// Use risk-specific checks across planning, implementation and independent review.
// See docs/PRODUCTION.md for the verification-loop rationale.
export function verificationGuide(task: string, role: 'plan' | 'build' | 'review') {
  const review = role === 'review'
  const shared =
    /\b(?:concurren\w*|desks?|multi[- ]?user|synchron\w+|shared state|offline|real[- ]?time|race|conflict|two (?:clients|users|sessions|tabs))\b/i.test(
      task,
    )
  const rules =
    /\b(?:parse\w*|serializ\w*|markdown|undo|round\w*|totals?|prices?|payments?|capacity|limits?|queue|waitlist|orders?|invariant\w*)\b/i.test(
      task,
    )
  const guidance = [
    review
      ? 'Independently try to disprove the most consequential claim. Explain which externally observable failure the evidence would actually catch, and any important blind spot.'
      : role === 'build'
        ? 'Cover the risky behavior through the real public interface. Before submission, try to break one assumption and preserve a minimal reproducer.'
        : 'Map each high-risk requirement to an observable result and a cheap way to disprove it. Prioritize one end-to-end critical journey with recovery.',
    'Prefer small behavioral checks over assertions about source text, snapshots of internals or mocks that restate the code. Identify redundant or slow tests without deleting checks. During iteration use relevant fast checks, supported caches and safe independent parallelism. Measure before claiming a speedup. Preserve every required final command and its exact evidence.',
  ]
  if (/\b(?:redesign|visual|styling|typography|look and feel|polish)\b/i.test(task))
    guidance.push(
      'Treat the visible result as the primary deliverable. Compare the original and revised designs at the same size and state. Identify the hierarchy, spacing, typography and interaction details that improve or regress. For app-wide work inventory shared and custom surfaces, check representative short and long content, and account for exceptions. Passing functional tests alone cannot establish visual quality. Distinguish observed renders from code inspection, and report any missing visual evidence.',
    )
  if (rules || shared)
    guidance.push(
      'State an invariant that must hold after every operation. Where practical generate a deterministic mix of boundary inputs and action sequences against an independent simple model. Retain the replay seed and smallest failing trace. Distinguish sampled coverage from proof.',
    )
  if (shared)
    guidance.push(
      'Check two independent clients in opposite orders, including a delayed response, retry and stale edit. After remote changes or switching records, reconcile visible success messages, totals, focus and unsaved drafts with authoritative state. A stale success that contradicts current data is a defect. For high-risk protocols consider bounded state exploration over two or three clients. State the bounds and assumptions.',
    )
  if (/\b(?:web|app|screen|UI|browser|form|page|mobile|desktop)\b/i.test(task))
    guidance.push(
      'Use real browser evidence when available and permitted. A mocked DOM cannot establish layout or usability. Follow the primary journey through success, interruption and recovery at narrow and desktop widths. Report exactly what was observed.',
    )
  if (/\b(?:sqlite|database|persist\w*|restart\w*)\b/i.test(task))
    guidance.push(
      'Distinguish in-memory reconnection from closing a process and reopening the same durable store. Never claim restart coverage without that evidence.',
    )
  return guidance.join(' ')
}
