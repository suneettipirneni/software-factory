import { z } from 'zod'
import { ciTopic, type CiTopic } from './ciTopic.ts'
import {
  changedRun,
  failed,
  sameRun,
  type WorkflowJob,
  type WorkflowSnapshot,
  type WorkflowRun,
} from './github.ts'

export const failureLimit = 6
export function selectable(job: WorkflowJob) {
  return (
    job.status === 'completed' &&
    (failed(job.conclusion) || job.steps.some((s) => failed(s.conclusion)))
  )
}

const id = z.int().positive()
const metadata = {
  name: z.string().max(1024),
  status: z.string().max(64),
  conclusion: z.string().max(64),
}
const loadedJob = z
  .object({
    ...metadata,
    id,
    stepCount: z.int().nonnegative(),
    steps: z.array(z.object({ ...metadata, number: id })).max(50),
  })
  .refine(
    (j) =>
      j.stepCount >= j.steps.length &&
      new Set(j.steps.map((s) => s.number)).size === j.steps.length,
  )

function selected(data: WorkflowSnapshot, ids: number[]) {
  const loaded = z.array(loadedJob).max(50).safeParse(data.jobs)
  if (!loaded.success) throw Error('Invalid workflow metadata. Reload jobs.')
  const jobs = loaded.data
  if (
    !Number.isSafeInteger(data.total) ||
    data.total < jobs.length ||
    new Set(jobs.map((j) => j.id)).size !== jobs.length
  )
    throw Error('Inconsistent job list. Reload jobs.')
  return ids.map((key) => {
    const job = jobs.find((j) => j.id === key)
    if (
      !job ||
      !selectable(job) ||
      job.steps.some((s) => failed(s.conclusion) && s.status !== 'completed')
    )
      throw Error('Selected failures changed. Reload jobs.')
    job.steps.sort((a, b) => a.number - b.number)
    return job
  })
}

export function ciSnapshot(
  run: WorkflowRun,
  previous: WorkflowSnapshot,
  current: WorkflowSnapshot,
  ids: number[],
): CiTopic {
  if (!sameRun(run, previous) || !sameRun(run, current)) throw Error(changedRun)
  if (!ids.length || ids.length > failureLimit || new Set(ids).size !== ids.length)
    throw Error('Select one to six failing jobs.')
  const keys = ids.toSorted((a, b) => a - b)
  const jobs = selected(current, keys)
  if (JSON.stringify(jobs) !== JSON.stringify(selected(previous, keys)))
    throw Error('Selected jobs changed. Reload jobs and review the failures again.')
  const { repo, run: number, attempt, head, name, headBranch } = run
  const result = ciTopic.safeParse({
    repo,
    run: number,
    attempt,
    head,
    name,
    headBranch,
    jobs: jobs.map((job) => {
      const failures = job.steps.filter((s) => failed(s.conclusion))
      const steps = failures
        .slice(0, 5)
        .map(({ number, name, conclusion }) => ({ number, name, conclusion }))
      return {
        id: job.id,
        name: job.name,
        conclusion: job.conclusion,
        steps,
        omitted: job.stepCount - job.steps.length + failures.length - steps.length,
      }
    }),
  })
  if (!result.success) throw Error('Cannot share invalid or unsafe workflow metadata.')
  return result.data
}
