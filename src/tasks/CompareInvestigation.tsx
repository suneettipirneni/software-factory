import { useEffect, useReducer } from 'react'
import { Copy, ExternalLink, GitCompareArrows, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { CiInvestigation } from '../../shared/ciInvestigation'
import { runSource } from '../../shared/github'
import { copy } from '../transcript/copy'
import { compareCi, type CiComparison } from '../workspace/compareCi'
import { readTransition } from '../workspace/githubWorkflow'
import { request } from '../workspace/storage'

const titles = {
  same: 'Selected failures still match',
  changed: 'Saved evidence changed',
  rerun: 'Newer attempt available',
}

// This read is advisory. Only /start can check evidence and admit a job.
export function CompareInvestigation({ pin }: { pin: CiInvestigation }) {
  const [state, send] = useReducer(readTransition<CiComparison>, { phase: 'idle', version: 0 })
  const { topic } = pin
  useEffect(() => {
    if (state.phase !== 'loading') return
    const controller = new AbortController()
    const { signal } = controller
    const { version } = state
    void compareCi(pin, <T,>(query: object) => request<T>('github', query, signal))
      .then((data) => {
        if (!signal.aborted) send({ type: 'received', data, version })
      })
      .catch(() => {
        if (!signal.aborted)
          send({
            type: 'failed',
            version,
            error: 'Comparison unavailable. Check GitHub access or retry.',
          })
      })
    return () => controller.abort()
  }, [state, pin])

  const pending = state.phase === 'loading'
  const result = state.phase === 'ready' ? state.data : undefined
  const run = result?.run
  return (
    <div className="ci-compare">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() =>
            send(
              pending
                ? { type: 'reset' }
                : { type: 'load', query: { repo: topic.repo, workflow: { run: topic.run } } },
            )
          }
        >
          {pending ? <X /> : <GitCompareArrows />}
          {pending
            ? 'Cancel comparison'
            : state.phase === 'idle'
              ? 'Compare latest run'
              : 'Compare again'}
        </Button>
        {run && (
          <Button type="button" size="xs" variant="ghost" onClick={() => copy(runSource(run))}>
            <Copy /> Copy run URL
          </Button>
        )}
      </div>
      <div role="status" aria-atomic="true">
        {pending && (
          <span className="flex items-center gap-1">
            <Spinner /> Checking the latest attempt…
          </span>
        )}
        {state.phase === 'failed' && state.error}
        {result && run && (
          <>
            <div className="flex flex-wrap items-center gap-x-2">
              <strong className="text-foreground">{titles[result.phase]}</strong>
              <a
                className="inline-flex items-center gap-1 text-primary hover:underline"
                href={runSource(run) + '/attempts/' + run.attempt}
                target="_blank"
                rel="noreferrer"
              >
                Attempt {run.attempt} <ExternalLink />
              </a>
              <code title={run.head}>{run.head.slice(0, 8)}</code>
              <bdi>{run.conclusion || run.status}</bdi>
            </div>
            {result.reasons.length > 0 && (
              <ul className="list-disc pl-4">
                {result.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
            {result.phase === 'same'
              ? 'Retry launch to verify again.'
              : 'Paste the run URL in GitHub to select failures for a new draft.'}
          </>
        )}
      </div>
    </div>
  )
}
