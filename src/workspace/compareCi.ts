import { z } from 'zod'
import { ciInvestigation, type CiInvestigation } from '../../shared/ciInvestigation.ts'
import { ciSnapshot, selectable } from '../../shared/ciSnapshot.ts'
import { ciTopic, type CiTopic } from '../../shared/ciTopic.ts'
import { changedRun, sameRun, type WorkflowRun } from '../../shared/github.ts'
import { verifyRunResponse } from './githubTarget.ts'

export type CiComparison = {
  run: WorkflowRun
  phase: 'same' | 'rerun' | 'changed'
  reasons: string[]
}

const { repo, run: id, attempt, head, name, headBranch } = ciTopic.shape
const identity = { repo, run: id, attempt, head }
const metadata = {
  name,
  status: z.string().regex(/^[a-zA-Z_]{1,64}$/),
  conclusion: z.string().regex(/^[a-zA-Z_]{0,64}$/),
}
function consistent({ status, conclusion }: { status: string; conclusion: string }) {
  return (status === 'completed') === Boolean(conclusion)
}
const empty = z.array(z.never()).max(0)
const latest = z.strictObject({
  repo,
  issues: empty,
  pulls: empty,
  unavailable: empty,
  runs: z
    .array(z.strictObject({ ...identity, ...metadata, headBranch }).refine(consistent))
    .length(1),
})
// Validate even when none of the pinned failures remain selectable.
const step = z.strictObject({ number: id, ...metadata }).refine(consistent)
const job = z
  .strictObject({
    id,
    ...metadata,
    stepCount: z.int().nonnegative(),
    steps: z.array(step).max(50),
  })
  .refine(consistent)
  .refine(
    (j) =>
      j.stepCount >= j.steps.length &&
      new Set(j.steps.map((s) => s.number)).size === j.steps.length,
  )
const jobsPage = z
  .strictObject({
    ...identity,
    total: z.int().nonnegative(),
    jobs: z.array(job).max(50),
  })
  .refine(
    (p) => p.total >= p.jobs.length && new Set(p.jobs.map((j) => j.id)).size === p.jobs.length,
  )

type Job = CiTopic['jobs'][number]
function jobChanges(before: Job, after: Job, reasons: string[]) {
  const label = 'Job ' + before.id
  if (before.name !== after.name) reasons.push(label + ' was renamed.')
  if (before.conclusion !== after.conclusion) reasons.push(label + ' changed conclusion.')
  if (before.omitted !== after.omitted) reasons.push(label + ' has a different omitted step count.')
  for (const saved of before.steps) {
    const current = after.steps.find((s) => s.number === saved.number)
    const step = label + ' step ' + saved.number
    if (!current) reasons.push(step + ' left the failure snapshot.')
    else {
      if (current.name !== saved.name) reasons.push(step + ' was renamed.')
      if (current.conclusion !== saved.conclusion) reasons.push(step + ' changed conclusion.')
    }
  }
  for (const current of after.steps)
    if (!before.steps.some((s) => s.number === current.number))
      reasons.push(label + ' step ' + current.number + ' entered the failure snapshot.')
}

export async function compareCi(
  pin: CiInvestigation,
  read: <T>(query: object) => Promise<T>,
): Promise<CiComparison> {
  const { topic, order, partial } = ciInvestigation.parse(pin)
  const { repo, run: number, attempt, head } = topic
  const query = { repo, workflow: { run: number } }
  const response = latest.safeParse(await read(query))
  if (!response.success) throw Error('Invalid workflow response. Refresh and retry.')
  verifyRunResponse(query, response.data)
  const run = response.data.runs[0]
  if (run.attempt < attempt) throw Error('GitHub returned an older attempt. Refresh and retry.')
  const reasons: string[] = []
  if (run.attempt > attempt)
    reasons.push('Attempt ' + attempt + ' was rerun as attempt ' + run.attempt + '.')
  if (run.head !== head) reasons.push('The workflow commit changed.')
  if (reasons.length) return { run, phase: run.attempt > attempt ? 'rerun' : 'changed', reasons }

  // readJobs also verifies the latest attempt after fetching the pinned page.
  const page = jobsPage.safeParse(await read({ repo, run: number, attempt, head }))
  if (!page.success) throw Error('Invalid workflow jobs. Refresh and retry.')
  const snapshot = page.data
  if (!sameRun(run, snapshot)) throw Error(changedRun)
  const incomplete = snapshot.total > snapshot.jobs.length
  if (run.name !== topic.name) reasons.push('The workflow name changed.')
  if (run.headBranch !== topic.headBranch) reasons.push('The workflow branch changed.')
  if (incomplete !== partial)
    reasons.push(incomplete ? 'The job list is now partial.' : 'The job list is now complete.')

  const selected = snapshot.jobs.filter((j) => order.includes(j.id) && selectable(j))
  const current = selected.length
    ? ciSnapshot(
        run,
        snapshot,
        snapshot,
        selected.map((j) => j.id),
      ).jobs
    : []
  for (const key of order) {
    const saved = topic.jobs.find((j) => j.id === key)!
    const result = current.find((j) => j.id === key)
    if (result) jobChanges(saved, result, reasons)
    else if (snapshot.jobs.some((j) => j.id === key))
      reasons.push('Job ' + key + ' is no longer a completed failure.')
    else
      reasons.push(
        'Job ' + key + (incomplete ? ' is absent from the partial list.' : ' is missing.'),
      )
  }
  return { run, phase: reasons.length ? 'changed' : 'same', reasons: reasons.slice(0, 6) }
}
