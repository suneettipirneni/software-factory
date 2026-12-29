import {
  changedRun,
  sameRun,
  type WorkflowRun,
  type WorkflowSnapshot,
  type GitHubData,
} from '../../shared/github.ts'
import { ciSnapshot } from '../team/ciDiscussion.ts'
import { verifyRunResponse } from './githubTarget.ts'

type Draft = { channel: string; note: string }
export type ShareState =
  | { phase: 'closed' }
  | (Draft & ({ phase: 'editing' | 'checking' } | { phase: 'retry' | 'stale'; message: string }))
type ShareEvent =
  | { type: 'open' | 'close' | 'confirm' }
  | { type: 'note' | 'channel'; value: string }
  | { type: 'retry' | 'stale'; request: ShareState; message: string }

export function ciShareTransition(state: ShareState, event: ShareEvent): ShareState {
  if (event.type === 'close') return { phase: 'closed' }
  if (state.phase === 'closed')
    return event.type === 'open' ? { phase: 'editing', channel: 'engineering', note: '' } : state
  const { channel, note } = state
  if (state.phase === 'checking') {
    if ((event.type === 'stale' || event.type === 'retry') && event.request === state)
      return { phase: event.type, message: event.message, channel, note }
    return state
  }
  if (state.phase === 'stale') return state
  if (event.type === 'note' || event.type === 'channel')
    return { phase: 'editing', channel, note, [event.type]: event.value }
  if (event.type === 'confirm') return { phase: 'checking', channel, note }
  return state
}

type Fetcher = <T>(query: object) => Promise<T>
export async function confirmFailures(
  run: WorkflowRun,
  previous: WorkflowSnapshot,
  ids: number[],
  read: Fetcher,
) {
  const { repo, run: number, attempt, head } = run
  const query = { repo, workflow: { run: number, attempt } }
  const data = await read<GitHubData>(query)
  verifyRunResponse(query, data)
  const current = data.runs[0]
  if (!sameRun(run, current) || current.name !== run.name || current.headBranch !== run.headBranch)
    throw Error(changedRun)
  // Fetch the selected attempt last. The server rechecks the current attempt
  // after reading jobs so a rerun cannot inherit the operator's selection.
  const snapshot = await read<WorkflowSnapshot>({ repo, run: number, head, attempt })
  return ciSnapshot(run, previous, snapshot, ids)
}
