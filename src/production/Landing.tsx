import { issueSnapshot, landingHold, type Board } from '../../shared/board'
import { useBoard } from '../board/useBoard'
import { useProjectWork } from './ProjectWork'
import { useEffect, useState } from 'react'
import { request } from '../workspace/storage'
import {
  ArrowDownToLine,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  FileDiff,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  History,
  ListChecks,
  Plus,
  RotateCcw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  landingPlatforms,
  type LandingState,
  type LandingBatch,
} from '../../shared/production/lander'
import { landingPause, type ProductionState } from '../../shared/production/contracts'
import type { Run } from './desk'
import { AuditRequirements } from './Forms'
import { Reading, TimingInstructions } from './Timing'
import { medianMs } from '../../shared/production/measurements'
import './landing.css'

const platforms = { linux: 'Linux', darwin: 'macOS', win32: 'Windows' }
const states = {
  idle: 'Queued',
  checking: 'Checking',
  ready: 'Ready to merge',
  cancelled: 'Cancelled',
  failed: 'Failed',
  landed: 'Landed',
}

function Checks({ batch }: { batch: LandingBatch }) {
  return (
    <div className="land-checks">
      {batch.error && <p role="alert">{batch.error}</p>}
      {batch.commit && (
        <>
          <div className="land-commit">
            <GitCommitHorizontal />
            <code>{batch.commit}</code>
          </div>
          {landingPlatforms.map((platform) => {
            const check = batch.checks.find((c) => c.platform === platform)
            const label = platforms[platform]
            if (!check)
              return (
                <div className="land-result" key={platform}>
                  <CircleDashed />
                  <strong>{label}</strong>
                  <span>{batch.status === 'checking' ? 'Waiting' : 'No result'}</span>
                </div>
              )
            const readings = batch.budgets?.map((budget) => ({
              budget,
              ms: medianMs(check.output, budget.name),
            }))
            const over = readings?.some(({ budget, ms }) => ms !== undefined && ms > budget.maxMs)
            const failed = !!check.exitCode || over
            return (
              <details key={platform}>
                <summary className="land-result">
                  {failed ? (
                    <CircleX className="land-fail" />
                  ) : (
                    <CircleCheck className="land-pass" />
                  )}
                  <strong>{label}</strong>
                  <span>{check.exitCode ? 'Failed' : over ? 'Over budget' : 'Passed'}</span>
                  <span>{check.durationMs.toLocaleString()} ms</span>
                  <ChevronRight />
                </summary>
                <div className="land-output">
                  {readings?.map(({ budget, ms }) => (
                    <div key={budget.name}>
                      {budget.name} median <Reading ms={ms} budget={budget} /> · limit{' '}
                      {budget.maxMs} ms
                    </div>
                  ))}
                  <pre>
                    Exit {check.exitCode} · {check.command}
                    {'\n'}
                    {check.output}
                  </pre>
                </div>
              </details>
            )
          })}
        </>
      )}
    </div>
  )
}

function Receipt({ run }: { run: Run }) {
  const [text, set] = useState('')
  const [error, warn] = useState('')
  return (
    <details className="land-receipt">
      <summary>
        <Plus />
        Add platform receipt
      </summary>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          try {
            run({ type: 'receipt', receipt: JSON.parse(text), trusted: true })
          } catch {
            warn('Paste the complete JSON object printed by check.mjs.')
          }
        }}
      >
        <label>
          Platform receipt
          <Textarea
            required
            value={text}
            onChange={(e) => {
              set(e.target.value)
              warn('')
            }}
            placeholder="Paste JSON from check.mjs"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <label className="prod-consent">
          <input required type="checkbox" key={text} />I reviewed this result and trust the machine
          that produced it.
        </label>
        <div>
          <Button size="sm">Record result</Button>
        </div>
      </form>
    </details>
  )
}

function RunChecks({
  batch,
  command,
  run,
}: {
  batch: LandingBatch
  command: string | null
  run: Run
}) {
  const setup = command?.startsWith('["--setup",')
  return (
    <div className="land-panel">
      <div className="land-heading">
        <strong>
          <ListChecks />
          Platform checks · {batch.checks.length} of 3
        </strong>
        <Button variant="outline" size="sm" onClick={() => run({ type: 'export' })}>
          <ArrowDownToLine />
          Download check.mjs
        </Button>
      </div>
      <Checks batch={batch} />
      <div className="land-guide">
        <p>
          Run the private snapshot on trusted hosts with Git and Node. Check the output for secrets
          before saving.
        </p>
        {setup ? (
          <>
            <p>Reuse the first receipt’s exact setup and test arguments.</p>
            <pre>{command}</pre>
          </>
        ) : (
          <pre>node check.mjs -- {batch.verify}</pre>
        )}
        <details>
          <summary>
            <ChevronRight />
            Setup and test requirements
          </summary>
          {!command && (
            <p>
              For dependency installation, insert <code>--setup npm ci</code> before <code>--</code>{' '}
              on every platform.
            </p>
          )}
          <p>
            Use identical arguments across platforms and split batches. If setup fails or the suite
            is missing, fix the environment and retry.
          </p>
          {batch.audit && <AuditRequirements />}
          {batch.budgets?.map((budget) => (
            <TimingInstructions key={budget.name} budget={budget} />
          ))}
        </details>
      </div>
      <Receipt key={batch.id + batch.checks.length} run={run} />
    </div>
  )
}

// The board provider retains cached issues during refresh. Never release the
// manual command from a snapshot that might predate this ready batch.
function useMergeCheck(project?: string, tip?: string, revision?: number) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<
    { key: string; phase: 'ready'; board: Board } | { key: string; phase: 'failed' }
  >()
  const key = project && tip ? JSON.stringify([project, tip, revision, attempt]) : undefined
  useEffect(() => {
    if (!key || !project) {
      setResult(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    void request<{ board: Board }>('board', { project, action: { type: 'read' } }, signal)
      .then(async ({ board }) => {
        if (signal.aborted) return
        // The board read may have stalled while a different window started
        // work. Check the exact batch and live writer after it resolves.
        const current = await request<ProductionState>(
          'production',
          { project, action: { type: 'read' } },
          signal,
        )
        if (signal.aborted) return
        if (
          current.revision !== revision ||
          current.landing.phase !== 'ready' ||
          current.landing.tip !== tip ||
          landingPause(current)
        ) {
          setResult({ key, phase: 'failed' })
          return
        }
        setResult({ key, phase: 'ready', board })
      })
      .catch(() => {
        if (!signal.aborted) setResult({ key, phase: 'failed' })
      })
    const onFocus = () => setAttempt((n) => n + 1)
    window.addEventListener('focus', onFocus)
    return () => {
      controller.abort()
      window.removeEventListener('focus', onFocus)
    }
  }, [key, project])
  return {
    check: result?.key === key ? result : undefined,
    recheck: () => setAttempt((n) => n + 1),
  }
}

export function Landing({ state, run }: { state: LandingState; run: Run }) {
  const { active, phase, queue, tip, branch } = state
  const { board, error, refresh, open, busy } = useBoard()
  const { desk } = useProjectWork()
  const working = desk.data && landingPause(desk.data)
  const { check, recheck } = useMergeCheck(
    desk.project,
    phase === 'ready' && !working && !busy ? (tip ?? undefined) : undefined,
    desk.data?.revision,
  )
  const verified = check?.phase === 'ready' ? check.board : undefined
  const latest = board && verified && board.revision > verified.revision ? board : verified
  const failed = !!error || check?.phase === 'failed' || desk.phase === 'error'
  const checking = working || failed || !latest || !board || !desk.data || desk.phase !== 'ready'
  const hold = phase === 'ready' && landingHold(latest, desk.data?.tickets ?? [], state.passed)
  const revised = hold && hold.kind === 'revised' ? hold.current : undefined
  const affected =
    revised &&
    desk.data?.tickets.find((t) => t.boardIssue === revised.id && state.passed.includes(t.id))
  const retry = phase === 'cancelled' || phase === 'failed'
  return (
    <article className="land">
      <div className="land-heading">
        <div>
          <h3>
            <GitMerge />
            Landing queue
          </h3>
          {branch && (
            <p className="land-target">
              <GitBranch />
              {branch.replace(/^refs\/heads\//, '')} ·{' '}
              {phase === 'landed' && queue.length
                ? 'Next batch queued'
                : phase === 'ready' && (checking || hold)
                  ? 'Merge on hold'
                  : states[phase]}
            </p>
          )}
        </div>
        {!!queue.length && !working && !active && phase !== 'ready' && (
          <Button size="sm" onClick={() => run({ type: 'prepare' })}>
            {retry ? <RotateCcw /> : <GitCommitHorizontal />}
            {retry ? 'Retry batch' : 'Prepare batch'}
          </Button>
        )}
      </div>
      {queue.length ? (
        <div className="land-panel">
          {queue.map((c) => {
            const passed = state.passed.includes(c.id)
            const checking = active?.candidateIds.includes(c.id)
            return (
              <details key={c.id}>
                <summary className="land-change">
                  {passed ? <CircleCheck className="land-pass" /> : <FileDiff />}
                  <strong>{c.title}</strong>
                  <span>{passed ? 'Passed' : checking ? 'Checking' : 'Queued'}</span>
                  <ChevronRight />
                </summary>
                <div className="land-output">
                  <code>{c.verify}</code>
                  <pre>{c.patch}</pre>
                </div>
              </details>
            )
          })}
        </div>
      ) : (
        <p>
          {phase === 'landed' ? 'Local fast-forward verified. ' : ''}No changes waiting to land.
        </p>
      )}
      {!!queue.length && !working && !active && phase !== 'ready' && (
        <p>
          Group up to three consecutive changes with the same test. Failed batches split
          automatically. You control the merge.
        </p>
      )}
      {working && <p role="status">{working}</p>}
      {!working && active && <RunChecks batch={active} command={state.command} run={run} />}
      {!working && phase === 'ready' && (checking || hold) && (
        <div className="land-panel" role="status">
          {checking ? (
            <>
              {failed
                ? 'Couldn’t verify the current board and batch.'
                : 'Checking the board before merging.'}{' '}
              {failed && (
                <Button
                  size="sm"
                  onClick={() => {
                    if (desk.phase === 'error') run({ type: 'read' })
                    refresh()
                    recheck()
                  }}
                >
                  Retry
                </Button>
              )}
            </>
          ) : (
            hold && (
              <>
                {hold.reason}{' '}
                <Button size="sm" onClick={() => open(hold.id)}>
                  View {hold.id}
                </Button>
                {affected && revised && tip && (
                  <section>
                    <strong>Updated brief · {revised.title}</strong>
                    <p className="whitespace-pre-wrap">{revised.description}</p>
                    <p>
                      Recheck this issue in a new comparison. The other patches stay queued and the
                      batch will need fresh checks.
                    </p>
                    <Button
                      size="sm"
                      onClick={() =>
                        run({
                          type: 'steer',
                          id: affected.id,
                          commit: tip,
                          revisedBrief: issueSnapshot(revised),
                          changes: 'Recheck the updated issue brief and verify all requirements.',
                        })
                      }
                    >
                      Request changes for {revised.id}
                    </Button>
                  </section>
                )}
              </>
            )
          )}
        </div>
      )}
      {phase === 'ready' && tip && !hold && !checking && (
        <div className="land-panel land-guide">
          <strong>Ready for a manual fast-forward</strong>
          <p>
            Review the patches and check your target branch. If approved, run this in the checkout.
            If the board changes, recheck before merging. Factory only verifies the result.
          </p>
          <pre>git merge --ff-only {tip}</pre>
          <Button size="sm" onClick={() => run({ type: 'confirm', commit: tip })}>
            <GitMerge />
            Verify manual merge
          </Button>
        </div>
      )}
      {!!queue.length &&
        !working &&
        (phase === 'cancelled' ? (
          <details>
            <summary>
              <ChevronRight />
              Discard queued changes
            </summary>
            <p>This removes every candidate. Previous batch records remain.</p>
            <Button size="sm" variant="destructive" onClick={() => run({ type: 'cancelLanding' })}>
              Discard queue
            </Button>
          </details>
        ) : (
          <div>
            <Button size="sm" variant="ghost" onClick={() => run({ type: 'cancelLanding' })}>
              Cancel batch
            </Button>
          </div>
        ))}
      {!!state.returned.length && (
        <details>
          <summary>
            <ChevronRight />
            {state.returned.length} returned for correction
          </summary>
          {state.returned.map((c) => (
            <p key={c.id}>{c.title}</p>
          ))}
        </details>
      )}
      {!!state.history.length && (
        <div className="land-history">
          <strong>
            <History />
            Past batches
          </strong>
          {state.history
            .slice()
            .reverse()
            .map((b) => (
              <details key={b.id}>
                <summary>
                  <ChevronRight />
                  {b.status} · {b.candidateIds.length}{' '}
                  {b.candidateIds.length === 1 ? 'change' : 'changes'}{' '}
                  {b.commit && <code>{b.commit.slice(0, 10)}</code>}
                </summary>
                <Checks batch={b} />
              </details>
            ))}
        </div>
      )}
    </article>
  )
}
