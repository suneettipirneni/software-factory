import { hasOperatorBlock } from '../shared/sessionPrompt.ts'
import { blockers } from '../shared/deliveries.ts'
import type { LocalState } from '../shared/contracts.ts'
import { revisionOf } from './revisions.ts'
import { isDeepStrictEqual } from 'node:util'
import { matchesInvestigation, type CiInvestigation } from '../shared/ciInvestigation.ts'
import { ciSnapshot } from '../shared/ciSnapshot.ts'
import { changedRun, sameRun, type GitHubData, type WorkflowSnapshot } from '../shared/github.ts'
import type { Admission } from './db/admissions.ts'

type Rows = LocalState['tasks']
// The overall collection revision can advance while another row in the
// same batch starts running. Preserve this row and its complete input graph.
export function ciQueueRevision(saved: Rows[number], rows: Rows) {
  const inputs = [saved]
  const blocked = blockers(saved, rows, (parent) => inputs.push(parent))
  if (blocked.length) throw Error('A prerequisite changed. Reopen the queue.')
  return revisionOf(inputs)
}

export type GitHubReader = (cwd: string, query: unknown) => Promise<unknown>
const stale =
  'The CI attempt or selected failures changed. Open the latest run and select the failures again.'

// The session form permits operator text around a single pinned selection.
// A reference or playbook containing the same text cannot stand in for it.
export function ciLaunch(input: Admission, saved?: CiInvestigation, handoff = '') {
  const pin = input.session?.investigation
  if (input.queueId !== undefined && !isDeepStrictEqual(pin, saved))
    throw Error('The queued CI selection changed. Reopen the original investigation.')
  if (!pin) return { phase: 'ordinary' } as const
  const instructions = input.session?.instructions
  if (
    !input.origin ||
    !input.requestId ||
    input.id ||
    input.side ||
    input.session?.handoff ||
    !instructions ||
    !matchesInvestigation(pin, instructions)
  )
    throw Error('Restore the original CI selection before starting a new investigation.')
  if (!hasOperatorBlock(input.prompt, instructions, input.session?.referenceReceipts, handoff))
    throw Error('The prompt does not contain the original CI instructions. Reopen the draft.')
  return { phase: 'verify', pin } as const
}

export async function verifyCiLaunch(
  cwd: string,
  pin: CiInvestigation,
  read: GitHubReader,
  guard: () => void,
) {
  const { topic, order, partial } = pin
  const { repo, run, attempt, head } = topic
  async function lookup<T>(query: unknown) {
    try {
      return (await read(cwd, query)) as T
    } catch (e) {
      if (e instanceof Error && e.message === changedRun) throw Error(stale)
      throw Error(
        'Could not verify CI with GitHub. Check GitHub CLI access and retry. No session started.',
      )
    }
  }
  const data = await lookup<GitHubData>({ repo, workflow: { run, attempt } })
  guard()
  const workflow = data.runs[0]
  if (
    data.runs.length !== 1 ||
    data.repo.toLowerCase() !== repo.toLowerCase() ||
    !sameRun(workflow, topic) ||
    workflow.name !== topic.name ||
    workflow.headBranch !== topic.headBranch
  )
    throw Error(stale)
  // readJobs checks the latest run again after loading the pinned attempt.
  const snapshot = await lookup<WorkflowSnapshot>({ repo, run, attempt, head })
  guard()
  try {
    const next = ciSnapshot(workflow, snapshot, snapshot, order)
    const incomplete = snapshot.total > snapshot.jobs.length
    if (incomplete !== partial || !isDeepStrictEqual({ ...next, repo }, topic)) throw Error(stale)
  } catch {
    throw Error(stale)
  }
}
