import { z } from 'zod'
import {
  changedRun,
  failed,
  runSource,
  sameRun,
  type GitHubData,
  type RunIdentity,
  type WorkflowSnapshot,
  type WorkflowRun,
} from '../shared/github.ts'

type Read = (args: string[]) => Promise<string>
const id = z.number().int().positive()
const sha = z.string().regex(/^[0-9a-f]{40}$/)
const summary = {
  name: z.string().max(1024),
  status: z.string().max(64),
  conclusion: z
    .string()
    .max(64)
    .nullish()
    .transform((c) => c ?? ''),
}
const runSchema = z.object({
  ...summary,
  databaseId: id,
  headSha: sha,
  headBranch: z.string().nullish(),
  attempt: id,
  url: z.string(),
})
const jobSchema = z.object({
  ...summary,
  id,
  head_sha: sha,
  run_id: id,
  run_attempt: id,
  html_url: z.string(),
  steps: z.array(z.object({ ...summary, number: id })).nullish(),
})
const page = z.object({
  total_count: z.number().int().nonnegative(),
  jobs: z.array(jobSchema).max(50),
})
const latest = z.object({ id, head_sha: sha, run_attempt: id, html_url: z.string() })
export const workflowSelector = z.strictObject({ run: id, attempt: id.optional() })
const metadata = latest.extend({ ...summary, head_branch: z.string().nullish() })

// Always query the current attempt. Historical attempt endpoints still
// succeed after a rerun, which could mislabel stale evidence as current.
export async function readRun(
  read: Read,
  repo: string,
  { run, attempt }: z.infer<typeof workflowSelector>,
): Promise<GitHubData> {
  const raw = await read([
    'api',
    '--method',
    'GET',
    'repos/' + repo + '/actions/runs/' + run,
    '--jq',
    '{id,head_sha,run_attempt,html_url,name,status,conclusion,head_branch}',
  ])
  let current: z.infer<typeof metadata>
  try {
    current = metadata.parse(JSON.parse(raw))
  } catch {
    throw Error('GitHub returned incomplete workflow metadata. Refresh the repository.')
  }
  const selected: WorkflowRun = {
    repo,
    run,
    attempt: current.run_attempt,
    head: current.head_sha,
    headBranch: current.head_branch ?? '',
    name: current.name,
    status: current.status,
    conclusion: current.conclusion,
  }
  const ownerRepo = /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\//.exec(current.html_url)?.[1]
  if (
    current.id !== run ||
    !ownerRepo ||
    ownerRepo.toLowerCase() !== repo.toLowerCase() ||
    current.html_url !== runSource({ ...selected, repo: ownerRepo }) ||
    (attempt !== undefined && attempt !== current.run_attempt)
  )
    throw Error(changedRun)
  return { repo, issues: [], pulls: [], runs: [selected], unavailable: [] }
}

export async function listRuns(read: Read, repo: string): Promise<WorkflowRun[]> {
  const raw = await read([
    'run',
    'list',
    '--repo',
    'github.com/' + repo,
    '--limit',
    '12',
    '--json',
    'databaseId,headSha,attempt,name,status,conclusion,url,headBranch',
  ])
  return z
    .array(runSchema)
    .max(12)
    .parse(JSON.parse(raw))
    .map(({ databaseId, headSha, url, headBranch, ...fields }) => {
      const run = { ...fields, repo, run: databaseId, head: headSha, headBranch: headBranch ?? '' }
      if (url.toLowerCase() !== runSource(run).toLowerCase()) throw Error(changedRun)
      return run
    })
}

// Ask gh to emit only workflow metadata. Never fetch logs, annotations or artifacts.
export async function readJobs(read: Read, identity: RunIdentity): Promise<WorkflowSnapshot> {
  const { repo, run, attempt, head } = identity
  const path = 'repos/' + repo + '/actions/runs/' + run
  const url = runSource(identity).toLowerCase()
  async function get<T>(endpoint: string, projection: string, schema: z.ZodType<T>) {
    let raw: string
    try {
      raw = await read(['api', '--method', 'GET', endpoint, '--jq', projection])
    } catch {
      throw Error(
        'Cannot read workflow metadata. Check gh auth status, Actions read access, run availability and response size.',
      )
    }
    try {
      return schema.parse(JSON.parse(raw))
    } catch {
      throw Error('GitHub returned incomplete job or run metadata. Refresh the repository.')
    }
  }
  const result = await get(
    path + '/attempts/' + attempt + '/jobs?per_page=50',
    '{total_count,jobs:[.jobs[] | {id,name,status,conclusion,head_sha,run_id,run_attempt,html_url,steps:[.steps[]? | {name,number,status,conclusion}]}]}',
    page,
  )
  if (
    result.total_count < result.jobs.length ||
    new Set(result.jobs.map((j) => j.id)).size !== result.jobs.length
  )
    throw Error('Inconsistent workflow job list. Refresh the repository.')
  const jobs = result.jobs.map((j) => {
    if (
      j.run_id !== run ||
      j.head_sha !== head ||
      j.run_attempt !== attempt ||
      j.html_url.toLowerCase() !== url + '/job/' + j.id
    )
      throw Error(changedRun)
    const steps = j.steps ?? []
    if (new Set(steps.map((s) => s.number)).size !== steps.length)
      throw Error('Duplicate step numbers. Refresh the repository.')
    // Keep late failures even when a long sequence of setup steps exceeds the cap.
    const visible =
      steps.length <= 50
        ? steps
        : steps
            .toSorted((a, b) => Number(failed(b.conclusion)) - Number(failed(a.conclusion)))
            .slice(0, 50)
            .sort((a, b) => a.number - b.number)
    return {
      id: j.id,
      name: j.name,
      status: j.status,
      conclusion: j.conclusion,
      steps: visible,
      stepCount: steps.length,
    }
  })
  // The attempt endpoint remains readable after a rerun. Check the current run last.
  const current = await get(path, '{id,head_sha,run_attempt,html_url}', latest)
  if (
    current.html_url.toLowerCase() !== url ||
    !sameRun(identity, {
      repo,
      run: current.id,
      head: current.head_sha,
      attempt: current.run_attempt,
    })
  )
    throw Error(changedRun)
  return { repo, run, head, attempt, jobs, total: result.total_count }
}
