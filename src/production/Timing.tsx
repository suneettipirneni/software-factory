import { Portrait } from '../workspace/Crew'
import { Input } from '@/components/ui/input'
import { Check, CircleCheck, CircleX, Timer } from 'lucide-react'
import type { CandidateEvidence, CandidateResult } from '../../shared/production/candidates'
import type { TimeBudget } from '../../shared/production/measurements'
import type { Ticket } from '../../shared/production/contracts'

export type BudgetDraft = { name: string; maxMs: string }

export function TimingInstructions({ budget }: { budget: TimeBudget }) {
  return (
    <p>
      The base commit must already contain the benchmark. Include at least three samples of{' '}
      <strong>{budget.name}</strong> in the final 6,000 characters of each suite’s output. The
      median must be at most {budget.maxMs} ms. Print one line per sample, for example{' '}
      <code>FACTORY_MS {budget.name} 1934.1</code>.
    </p>
  )
}

export function BudgetFields({
  draft,
  change,
  budget,
}: {
  draft?: BudgetDraft
  change: (draft?: BudgetDraft) => void
  budget?: TimeBudget
}) {
  return (
    <div className="prod-stack">
      <label className="prod-consent">
        <input
          type="checkbox"
          checked={!!draft}
          onChange={(e) => change(e.target.checked ? { name: '', maxMs: '' } : undefined)}
        />
        Set a time budget
      </label>
      {draft && (
        <>
          <div className="prod-grid">
            <label>
              Workload name
              <Input
                required
                value={draft.name}
                maxLength={48}
                placeholder="cold-start"
                onChange={(e) => change({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              Maximum median (ms)
              <Input
                required
                value={draft.maxMs}
                type="number"
                step="any"
                max={3600000}
                placeholder="2000"
                onChange={(e) => change({ ...draft, maxMs: e.target.value })}
              />
            </label>
          </div>
          {budget ? (
            <TimingInstructions budget={budget} />
          ) : (
            <p>
              Start with a lowercase letter. Use lowercase letters, digits and hyphens. Enter a time
              above zero and up to 3,600,000 ms.
            </p>
          )}
        </>
      )}
    </div>
  )
}

export function Reading({ ms, budget }: { ms?: number; budget: TimeBudget }) {
  if (ms === undefined) return <span className="text-muted-foreground">No median</span>
  const over = ms > budget.maxMs
  return (
    <span className="prod-reading" data-over={over}>
      {ms} ms{over ? ' · over' : ''}
    </span>
  )
}

function Measurement({
  row,
  budget,
  scale,
}: {
  row: CandidateEvidence
  budget?: TimeBudget
  scale: number
}) {
  const failed = row.exitCode !== 0 || !!row.regression
  if (!budget || row.elapsedMs === undefined) {
    const Icon = failed ? CircleX : CircleCheck
    return (
      <span className="proof-result" data-failed={failed} title={row.model}>
        {failed || !budget ? (
          <>
            <Icon />
            {failed ? 'Exit ' + row.exitCode : 'Passed'}
          </>
        ) : (
          'No median'
        )}
      </span>
    )
  }
  return (
    <span className="proof-measurement" title={row.model}>
      <span aria-hidden="true" className="proof-track">
        <span
          style={{ width: (row.elapsedMs / scale) * 100 + '%' }}
          data-over={row.elapsedMs > budget.maxMs}
        />
      </span>
      <Reading ms={row.elapsedMs} budget={budget} />
      {row.exitCode !== 0 && <span>Exit {row.exitCode}</span>}
    </span>
  )
}

// Keep each independent run visible. A second round must never average away a failure.
export function TimingTable({
  result,
  ticket,
  title,
}: {
  result: CandidateResult
  ticket: Ticket
  title: string
}) {
  const { budget, models, observation } = ticket
  if (!result.evidence.length)
    return <p className="proof-empty">No command results recorded for this comparison.</p>
  const scale = Math.max(0.001, ...result.evidence.map((e) => e.elapsedMs ?? 0))
  return (
    <div className="proof-matrix">
      <table aria-label={title + (budget ? ' · ' + budget.name + ' medians' : ' · checks')}>
        {budget && (
          <caption>
            <div className="proof-metric">
              <span>
                <Timer />
                {budget.name} · median ≤ {budget.maxMs} ms
              </span>
              <span>
                Baseline <Reading ms={observation?.baselineMs} budget={budget} />
                {observation?.baselineTest && ' · exit ' + observation.baselineTest.exitCode}
              </span>
            </div>
          </caption>
        )}
        <thead>
          <tr>
            <th scope="col">Check</th>
            {([0, 1] as const).map((id) => (
              <th key={id} scope="col">
                <span className="proof-column">
                  <span className="proof-letter">{id ? 'B' : 'A'}</span>
                  <span className="proof-model" title={models[id]}>
                    {models[id]}
                  </span>
                  {result.winner === id && (
                    <span className="proof-winner">
                      <Check />
                      Selected
                    </span>
                  )}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        {Array.from({ length: result.rounds }, (_, index) => index + 1).map((round) => (
          <tbody key={round}>
            {result.rounds > 1 && (
              <tr>
                <th scope="rowgroup" colSpan={3}>
                  Round {round}
                </th>
              </tr>
            )}
            {['Builder', 'Reviewer 1', 'Reviewer 2'].map((label, i) => (
              <tr key={label}>
                <th scope="row" title={i ? models[i + 1] : undefined}>
                  <span className="proof-role">
                    <Portrait name={i ? 'Reviewer' : 'Builder'} />
                    {label}
                  </span>
                </th>
                {([0, 1] as const).map((candidate) => {
                  const model = models[i === 0 ? candidate : i + 1]
                  const row = result.evidence.find(
                    (e) => e.round === round && e.candidate === candidate && e.model === model,
                  )
                  return (
                    <td key={candidate}>
                      {row ? (
                        <Measurement row={row} budget={budget} scale={scale} />
                      ) : (
                        <span className="text-muted-foreground">No check</span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}
