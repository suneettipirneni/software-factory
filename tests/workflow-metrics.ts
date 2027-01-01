// Runs in the renderer. Record visible callback intervals only. This measures
// opportunities to paint, not whether every WebGL frame reached the display.
export function observeFrames() {
  const gaps: number[] = []
  let last: number | undefined
  let interruptions = 0
  function reset() {
    if (document.hidden) interruptions++
    last = undefined
  }
  function tick(now: number) {
    if (last !== undefined && !document.hidden && now > last) gaps.push(now - last)
    last = now
    frame = requestAnimationFrame(tick)
  }
  document.addEventListener('visibilitychange', reset)
  let frame = requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(frame)
    document.removeEventListener('visibilitychange', reset)
    return { gaps, interruptions }
  }
}

export function frameMetrics({
  gaps,
  interruptions,
}: ReturnType<ReturnType<typeof observeFrames>>) {
  if (!gaps.length) return { phase: 'unobserved' as const, interruptions }
  const sorted = [...gaps].sort((a, b) => a - b)
  const percentile = (fraction: number) =>
    Number(sorted[Math.ceil(sorted.length * fraction) - 1].toFixed(1))
  return {
    phase: 'sampled' as const,
    samples: gaps.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
    max: percentile(1),
    over100ms: gaps.filter((gap) => gap > 100).length,
    interruptions,
  }
}

export function summarizeRun(journal: string) {
  const timestamp = /^# Factory developer workflow • (\S+)/.exec(journal)?.[1]
  const time = Date.parse(timestamp || '')
  if (!Number.isFinite(time)) return
  const events = journal.split('\n').filter((line) => /^\d+s · /.test(line))
  const last = events.at(-1)
  const phase = last?.endsWith('Workflow complete.')
    ? 'completed'
    : events.some((line) => line.includes('· FAILED ·'))
      ? 'failed'
      : 'incomplete'
  const turns = events.flatMap((line) => {
    const m =
      /· (04-builder|06-revision) · (\d+) distinct text lengths, peak (\d+) animated spans, (\d+) worker positions/.exec(
        line,
      )
    if (!m) return []
    return [{ role: m[1], lengths: Number(m[2]), animated: Number(m[3]), positions: Number(m[4]) }]
  })
  const frames = events.flatMap((line) => {
    const match =
      /· (04-builder|06-revision) · (\d+) visible frame intervals · median ([\d.]+) ms · p95 ([\d.]+) ms · max ([\d.]+) ms · (\d+) over 100 ms · (\d+) background interruptions$/.exec(
        line,
      )
    if (!match) return []
    const [samples, median, p95, peak, slow, hidden] = match.slice(2).map(Number)
    if (!samples || ![median, p95, peak, slow, hidden].every(Number.isFinite)) return []
    return [{ role: match[1], samples, median, p95, peak, slow, hidden }]
  })
  return {
    time,
    phase,
    seconds: last ? parseInt(last, 10) : undefined,
    captures: events.filter((line) => /\([\w-]+\.png\)/.test(line)).length,
    turns,
    frames,
    delivery:
      events.some((line) => line.includes('delivery · 36 independent discount checks passed')) &&
      events.some((line) => line.includes('The new worktree matches the downloaded patch.')),
    replay: events.some((line) => line.includes('replay · 36 independent discount checks passed')),
  }
}

export type RunSummary = NonNullable<ReturnType<typeof summarizeRun>> & { id: string }

export function comparison(current: RunSummary, history: RunSummary[]) {
  const previous = history.filter((r) => r.time < current.time).sort((a, b) => b.time - a.time)
  const baseline = previous.find((r) => r.phase === 'completed')
  // Keep the last failure in view even when the last successful run was older.
  const runs = [current, ...new Set([previous[0], baseline].filter((r) => !!r))]
  const lines = [
    '# Developer run comparison',
    '',
    '| Run | UTC | Outcome | Seconds | Captures | Builder | Revision | Worktree | Replay checks |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const r of runs) {
    const metrics = (role: string) => {
      const turn = r.turns.find((t) => t.role === role)
      return turn ? [turn.lengths, turn.animated, turn.positions].join(' / ') : '—'
    }
    const link = r === current ? 'index.html' : '../' + r.id + '/index.html'
    lines.push(
      '| ' +
        [
          '[' + r.id + '](' + link + ')',
          new Date(r.time).toISOString(),
          r.phase,
          r.seconds ?? '—',
          r.captures,
          metrics('04-builder'),
          metrics('06-revision'),
          r.delivery ? 'Verified' : 'Unconfirmed',
          r.replay ? '36 passed' : 'Unconfirmed',
        ].join(' | ') +
        ' |',
    )
  }
  lines.push(
    '',
    'Each turn lists distinct text lengths, peak animated spans and distinct worker positions. Counts depend on the reply and sampling cadence. Durations include model and local test time. An incomplete run reports the last observed second.',
    '',
    '## Visible frame intervals',
    '',
    '| Run | Turn | Samples | Median (ms) | p95 (ms) | Peak (ms) | Over 100 ms | Background interruptions |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  )
  for (const run of runs) {
    for (const frame of run.frames) {
      const { role, samples, median, p95, peak, slow, hidden } = frame
      const turn = role === '04-builder' ? 'Builder' : 'Revision'
      lines.push('| ' + [run.id, turn, samples, median, p95, peak, slow, hidden].join(' | ') + ' |')
    }
  }
  lines.push(
    '',
    'Only sampled turns appear. These intervals measure opportunities to render while the window is visible. Startup and time in the background are excluded.',
    '',
  )
  return lines.join('\n')
}

export async function measureFrames(page: import('@playwright/test').Page) {
  const recording = await page.evaluateHandle(observeFrames)
  return async () => {
    try {
      const data = await recording.evaluate((finish) => finish())
      return frameMetrics(data)
    } finally {
      await recording.dispose()
    }
  }
}

export type FloorSync =
  | { phase: 'matched' }
  | { phase: 'catching-up'; expected: string; since: number }
  | { phase: 'stalled'; expected: string; observed: string }

export function sampleFloor(
  prior: FloorSync,
  stage: string,
  worker: string | undefined,
  now: number,
): FloorSync {
  if (prior.phase === 'stalled') return prior
  const expected = stage === 'In review' ? 'Review' : stage
  const observed = worker?.split(':')[0] || 'missing'
  if (observed === expected) return { phase: 'matched' }
  if (prior.phase === 'matched' || prior.expected !== expected)
    return { phase: 'catching-up', expected, since: now }
  if (now - prior.since >= 2000) return { phase: 'stalled', expected, observed }
  return prior
}

// Inspector outcomes and worker stations are different domains. Only active
// samples and an operator review can participate in floor timing.
export type TurnWatch =
  { phase: 'following' | 'reopening' | 'reviewing' } | { phase: 'ended'; reason: string }

export function observeTurn(prior: TurnWatch, stage: string): TurnWatch {
  if (prior.phase === 'ended') return prior
  if (['Blocked', 'Stalled', 'Stopped', 'Failed', 'Interrupted'].includes(stage))
    return { phase: 'ended', reason: stage }
  if (stage === 'In review') return { phase: 'reviewing' }
  if (prior.phase === 'following') {
    if (stage === 'Completed') return { phase: 'reopening' }
    if (['Queued', 'Planning', 'Building', 'Testing'].includes(stage)) return prior
  }
  return { phase: 'ended', reason: 'Unexpected ' + stage + ' while ' + prior.phase }
}

export const repairInstructions =
  'Work only in this disposable fixture. Send a short progress message. Run node --test ledger.test.mjs to reproduce the existing failure. Use factory_report_friction once to file the actual failure with evidence and a suggestion. Use apply_patch to fix the bug in ledger.mjs. Changes are restricted to ledger.mjs. Run node --test ledger.test.mjs again. Allow verification and independent review. Summarize before and after in Markdown. Do not commit, use the network or delegate.'
