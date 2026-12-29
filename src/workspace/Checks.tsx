import { useState } from 'react'
import { checksQuery, checkHandoff } from './githubChecks'
import { useGitHubRead } from './useGitHubRead'
import { CircleCheck, AlertCircle, Clock, ShieldCheck, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import type { WorkItem, CheckResult } from '../../shared/github'
import type { Draft } from './library'

export function Checks({
  repo,
  disabled,
  item,
  start,
}: {
  repo: string
  disabled: boolean
  item: WorkItem
  start: (draft: Draft) => void
}) {
  const [notice, setNotice] = useState('')
  const { state, send, busy, error } = useGitHubRead<CheckResult[]>(onLoaded)
  // A verification retains the inspected snapshot. A failed read must retire it.
  const data = state.phase === 'ready' || state.phase === 'loading' ? state.data : undefined
  const verifying = busy && !!data
  function onLoaded(results: CheckResult[]): void {
    if (disabled) return
    const action = checkHandoff(state, results, repo, item)
    if (action.phase === 'changed')
      setNotice('Failed checks changed. Review the updated results before drafting.')
    if (action.phase === 'verified') start(action.draft)
  }
  function load(verify = false) {
    setNotice('')
    send({ type: 'load', query: checksQuery(repo, item), keepPrevious: verify })
  }
  const failed = data?.filter((c) => c.result === 'failed') || []
  return (
    <>
      <Button variant="outline" disabled={busy || disabled} aria-busy={busy} onClick={() => load()}>
        {busy ? <Spinner aria-hidden /> : <ShieldCheck />}
        {verifying
          ? 'Verifying checks…'
          : busy
            ? 'Loading checks…'
            : data
              ? 'Refresh checks'
              : error
                ? 'Retry checks'
                : 'Load checks'}
      </Button>
      {notice && (
        <Alert role="status" className="min-w-0 basis-full">
          <TriangleAlert />
          <AlertDescription className="wrap-anywhere text-xs text-amber-200">
            {notice}
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive" className="min-w-0 basis-full">
          <AlertCircle />
          <AlertDescription className="wrap-anywhere text-xs">{error}</AlertDescription>
        </Alert>
      )}
      {data && (
        <section className="ci-checks" aria-label="Pull request checks" aria-busy={verifying}>
          <header>
            <strong>
              {data.length
                ? data.length +
                  (data.length === 1 ? ' check' : ' checks') +
                  ' · ' +
                  failed.length +
                  ' failed'
                : 'No checks reported'}
            </strong>
            {!!failed.length && (
              <Button size="sm" disabled={busy || disabled} onClick={() => load(true)}>
                Investigate failures
              </Button>
            )}
          </header>
          {data.map((c, i) => (
            <div key={i} data-result={c.result}>
              {c.result === 'failed' ? (
                <AlertCircle />
              ) : c.result === 'passed' ? (
                <CircleCheck />
              ) : (
                <Clock />
              )}
              <span>{c.name}</span>
              <small>{c.state}</small>
            </div>
          ))}
        </section>
      )}
    </>
  )
}
