import { useEffectEvent, useLayoutEffect, useReducer } from 'react'
import { ArrowUpRight, CheckCircle2, ChevronRight, RefreshCw, Workflow } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  changedRun,
  failed,
  runSource,
  sameRun,
  type WorkflowRun,
  type WorkflowSnapshot,
} from '../../shared/github'
import { EditorSplit } from './EditorSplit'
import { request } from './storage'
import type { Draft } from './library'
import {
  failureLimit,
  investigationDraft,
  jobOutcome,
  jobTransition,
  selectable,
} from './githubFailures'
import { CiDiscussion } from './CiDiscussion'
import type { ShareTarget } from '../team/githubDiscussion'
import { ciDiscussion } from '../team/ciDiscussion'
import { WorkflowSteps } from './WorkflowSteps'
import type { Task } from '../tasks/types'
import { ciWork } from './ciWork'
import { ciOverlap } from './ciOverlap'
import { CiWorkList } from './CiWorkList'
import { CiDraft } from './CiDraft'
import { openRuns, matchingRuns, runTransition } from './githubQueue'
import './githubActions.css'

type Start = (draft: Draft) => void
type Sessions = { tasks: Task[]; show: (task: Task) => void }
function Jobs({
  tasks,
  show,
  run,
  start,
  refresh,
  share,
}: {
  run: WorkflowRun
  start: Start
  refresh: () => void
  share: ShareTarget
} & Sessions) {
  const [state, send] = useReducer(jobTransition, { phase: 'loading' })
  const work = ciWork(share.project, run, tasks, share.posts)
  const openDraft = useEffectEvent((draft: Draft, ids: number[], scope: string) => {
    if (ciOverlap(work, ids).scope !== scope)
      throw Error('Related sessions changed. Review the selection and try again.')
    start({ ...draft, repo: share.project })
  })
  const url = runSource(run)
  useLayoutEffect(() => {
    if (state.phase !== 'loading' && state.phase !== 'verifying') return
    let active = true
    const { repo, run: id, attempt, head } = run
    void request<WorkflowSnapshot>('github', { repo, run: id, attempt, head })
      .then((data) => {
        if (!active) return
        if (!sameRun(run, data)) throw Error(changedRun)
        if (state.phase === 'loading') send({ type: 'received', request: state, data })
        else {
          openDraft(investigationDraft(run, state.data, data, state.ids), state.ids, state.scope)
          send({ type: 'verified', request: state })
        }
      })
      .catch((error) => {
        if (active)
          send({
            type: 'error',
            request: state,
            message: error instanceof Error ? error.message : 'Cannot load jobs.',
          })
      })
    return () => {
      active = false
    }
  }, [state, run])
  if (state.phase === 'loading') return <p role="status">Loading jobs for attempt {run.attempt}…</p>
  if (state.phase === 'failed' || state.phase === 'stale')
    return (
      <Alert className="gh-jobs-error">
        <AlertDescription>{state.message}</AlertDescription>
        <Button
          size="xs"
          variant="outline"
          onClick={state.phase === 'stale' ? refresh : () => send({ type: 'reload' })}
        >
          {state.phase === 'stale' ? 'Refresh repository' : 'Retry jobs'}
        </Button>
      </Alert>
    )
  const { data, ids } = state
  const pending = state.phase === 'verifying'
  const outcome = jobOutcome(run, data)
  const count = outcome.phase === 'failures' ? outcome.failures : 0
  return (
    <section className="gh-jobs" aria-label="Workflow jobs" aria-busy={pending}>
      <header>
        {outcome.phase === 'passed' ? (
          <strong role="status" className="gh-passed">
            <CheckCircle2 aria-hidden size={15} />{' '}
            {data.total === 1 ? '1 job passed' : 'All ' + data.total + ' jobs passed'} on attempt{' '}
            {run.attempt}
          </strong>
        ) : (
          <strong>
            {data.jobs.length} of {data.total} jobs · {count} with failures
          </strong>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={pending}
          aria-label="Reload jobs"
          onClick={() => send({ type: 'reload' })}
        >
          <RefreshCw />
        </Button>
        {ids.length > 0 && (
          <Button
            size="xs"
            variant="ghost"
            disabled={pending}
            onClick={() => send({ type: 'clear' })}
          >
            Clear
          </Button>
        )}
        <CiDiscussion target={share} run={run} data={data} ids={ids} disabled={pending} />
        {count > 0 &&
          (pending ? (
            <>
              <span role="status">Checking run…</span>
              <Button size="sm" variant="outline" onClick={() => send({ type: 'cancel' })}>
                Cancel
              </Button>
            </>
          ) : (
            <CiDraft
              data={data}
              ids={ids}
              work={work}
              show={show}
              verify={(ids, scope) => send({ type: 'verify', ids, scope })}
            />
          ))}
      </header>
      {state.phase === 'ready' && state.notice && (
        <Alert>
          <AlertDescription>{state.notice}</AlertDescription>
        </Alert>
      )}
      <CiWorkList work={work} data={data} show={show} />
      {data.jobs.length < data.total && (
        <Alert>
          <AlertDescription>
            Partial results. Open the run on GitHub to see all jobs.
          </AlertDescription>
        </Alert>
      )}
      {ids.length === failureLimit && <p>Six selected. Deselect a job to add another.</p>}
      {!count && outcome.phase !== 'passed' && (
        <p>
          {data.total === 0 && failed(run.conclusion)
            ? 'GitHub marked this run as failed but returned no jobs. Open the attempt on GitHub for details.'
            : 'No completed failures in the loaded jobs. Reload to check for updates.'}
        </p>
      )}
      {data.jobs
        .toSorted((a, b) => Number(selectable(b)) - Number(selectable(a)))
        .map((job) => {
          const selected = ids.includes(job.id)
          const source = url + '/job/' + job.id
          return (
            <Collapsible
              key={job.id}
              defaultOpen={selectable(job)}
              className="gh-job"
              data-selected={selected}
            >
              <header>
                <Checkbox
                  aria-label={'Select ' + job.name}
                  disabled={
                    !selectable(job) || pending || (!selected && ids.length >= failureLimit)
                  }
                  checked={selected}
                  onCheckedChange={() => send({ type: 'toggle', id: job.id })}
                />
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm" className="min-w-0 flex-1" title={job.name}>
                    <ChevronRight />
                    <span className="line-clamp-2 flex-1 text-left whitespace-normal">
                      {job.name}
                    </span>
                  </Button>
                </CollapsibleTrigger>
                <Badge variant={failed(job.conclusion) ? 'destructive' : 'secondary'}>
                  {job.conclusion || job.status}
                </Badge>
                <Button asChild size="icon-xs" variant="ghost">
                  <a
                    aria-label={'Open job ' + job.name}
                    href={source}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <ArrowUpRight />
                  </a>
                </Button>
              </header>
              <WorkflowSteps job={job} source={source} />
            </Collapsible>
          )
        })}
      {count > 0 && (
        <small>
          Metadata only. A draft includes up to five failed steps per selected job. No logs or
          credentials are requested.
        </small>
      )}
    </section>
  )
}

function RunContext({ run, share }: { run: WorkflowRun; share: ShareTarget }) {
  const threads = share.posts
    .filter(
      (p) =>
        p.repo === share.project &&
        p.ci?.repo.toLowerCase() === run.repo.toLowerCase() &&
        p.ci.run === run.run &&
        !p.parent &&
        !p.assignment,
    )
    .reverse()
  return (
    <aside className="gh-item-meta gh-run-context" aria-label="Run details">
      <section>
        <h3>Workflow</h3>
        <strong>
          <bdi>{run.name}</bdi>
        </strong>
        <span>
          Attempt {run.attempt} · {run.conclusion || run.status}
        </span>
        <code>
          <bdi>{run.headBranch || 'No branch'}</bdi>
        </code>
      </section>
      <section>
        <h3>Team discussions</h3>
        {!threads.length && <span>Select failed jobs to start a local discussion.</span>}
        {threads.map((post) => {
          const topic = post.ci!
          const link = ciDiscussion(share.project, topic, share.posts)
          if (link.phase !== 'linked') return <span key={post.id}>Discussion unavailable</span>
          const prior = topic.attempt !== run.attempt
          return (
            <Button
              type="button"
              className="ci-thread-link"
              key={post.id}
              variant="ghost"
              size="sm"
              onClick={() => share.open(link.root)}
            >
              <span>
                #{post.channel} · Attempt {topic.attempt}
              </span>
              <strong>
                <bdi>{topic.jobs.map((j) => j.name).join(', ')}</bdi>
              </strong>
              <span>
                {topic.head !== run.head
                  ? 'Different commit'
                  : prior
                    ? 'Earlier attempt'
                    : 'Current attempt'}
              </span>
            </Button>
          )
        })}
      </section>
    </aside>
  )
}
export function GitHubActions({
  initialRun,
  tasks,
  show,
  share,
  exact,
  refresh,
  repo,
  runs,
  start,
  disabled,
  unavailable,
}: {
  share: ShareTarget
  initialRun?: WorkflowRun
  exact: boolean
  refresh: () => void
  repo: string
  runs: WorkflowRun[]
  start: Start
  disabled: boolean
  unavailable: boolean
} & Sessions) {
  const available = runs.filter((r) => r.repo === repo)
  const [state, send] = useReducer(runTransition, openRuns(available, initialRun))
  const rows = matchingRuns(available, state)
  const run = state.phase === 'inspecting' && rows.includes(state.run) ? state.run : undefined
  if (disabled)
    return <p role="status">Connect or refresh the repository to inspect workflow runs.</p>
  if (unavailable)
    return (
      <Alert>
        <AlertDescription>
          Actions unavailable. Check gh auth status and Actions read access, then refresh the
          repository.
        </AlertDescription>
      </Alert>
    )
  return (
    <div className="gh-grid">
      <EditorSplit name="github">
        {exact && run ? (
          <RunContext run={run} share={share} />
        ) : (
          <div className="gh-list">
            <Input
              aria-label="Search workflow runs"
              value={state.query}
              placeholder="Workflow, branch, SHA, result…"
              type="search"
              onChange={(e) =>
                send({ type: 'filter', filters: { query: e.target.value }, runs: available })
              }
            />
            <label className="gh-run-filter">
              <Checkbox
                checked={state.failuresOnly}
                onCheckedChange={(checked) =>
                  send({
                    type: 'filter',
                    filters: { failuresOnly: checked === true },
                    runs: available,
                  })
                }
              />
              Failures only{' '}
              <span role="status">
                {rows.length} of {available.length}
              </span>
            </label>
            {rows.map((r) => (
              <button
                key={r.run}
                aria-pressed={r === run}
                data-failed={failed(r.conclusion)}
                onClick={() => send({ type: 'inspect', run: r, runs: available })}
              >
                <Workflow />
                <span>
                  {r.name}
                  <small>
                    #{r.run} · {r.headBranch} · {r.conclusion || r.status}
                  </small>
                </span>
              </button>
            ))}
            {!rows.length && (
              <p>{available.length ? 'No matching runs' : 'No workflow runs loaded'}</p>
            )}
          </div>
        )}
        <article>
          {!run && !!rows.length && <p className="gh-empty">Select a run to load its jobs.</p>}
          {run && (
            <>
              <header className="gh-item-title">
                <h2>{run.name}</h2>
                <a
                  href={runSource(run) + '/attempts/' + run.attempt}
                  target="_blank"
                  rel="noreferrer"
                >
                  Run #{run.run} · attempt {run.attempt} <ArrowUpRight size={13} />
                </a>
              </header>
              <p className="gh-branch gh-run-ref">
                <span>
                  {run.conclusion || run.status} · {run.headBranch}
                </span>
                <a
                  href={'https://github.com/' + repo + '/commit/' + run.head}
                  title={'Open commit ' + run.head}
                  target="_blank"
                  rel="noreferrer"
                >
                  <code>{run.head.slice(0, 10)}</code>
                </a>
              </p>
              <Jobs
                tasks={tasks}
                show={show}
                share={share}
                refresh={refresh}
                key={JSON.stringify([repo, run.run, run.attempt, run.head])}
                run={run}
                start={start}
              />
            </>
          )}
        </article>
      </EditorSplit>
    </div>
  )
}
