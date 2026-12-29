import { readPullPatch } from './githubPatch.ts'
import { itemSelector, readItem } from './githubItem.ts'
import { listRuns, readJobs, readRun, workflowSelector } from './githubActions.ts'
import { readReviewThreads } from './githubReviews.ts'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { GitHubData, CheckResult } from '../shared/github.ts'
const execute = promisify(execFile)
const name = z
  .string()
  .regex(/^[a-zA-Z0-9][\w-]{0,38}\/[a-zA-Z0-9_.-]{1,100}$/)
  .refine((s) => !['.', '..'].includes(s.split('/')[1]))
export const githubRequest = z
  .object({
    repo: name.optional(),
    item: itemSelector.optional(),
    workflow: workflowSelector.optional(),
    run: z.number().int().positive().optional(),
    attempt: z.number().int().positive().optional(),
    pull: z.number().int().positive().optional(),
    reviews: z.number().int().positive().max(2147483647).optional(),
    head: z
      .string()
      .regex(/^[a-f0-9]{40}$/)
      .optional(),
    checks: z.number().int().positive().optional(),
  })
  .strict()
  .refine(
    ({ repo, item, workflow, pull, checks, reviews, head, run, attempt }) =>
      (!(item || workflow) || !!repo) &&
      [item, workflow, pull, checks, reviews, run].filter(Boolean).length <= 1 &&
      (run
        ? !!repo && !!head && !!attempt
        : !attempt && (!head || !!reviews || !!pull || !!checks)),
  )
const checks = z.object({
  statusCheckRollup: z
    .array(
      z.object({
        name: z.string().nullish(),
        context: z.string().nullish(),
        state: z.string().nullish(),
        status: z.string().nullish(),
        conclusion: z.string().nullish(),
      }),
    )
    .nullish(),
})
export function checkResults(raw: unknown): CheckResult[] {
  return (checks.parse(raw).statusCheckRollup || []).map((row) => {
    const state = row.conclusion || row.state || row.status || 'UNKNOWN'
    return {
      name: row.name || row.context || 'Unnamed check',
      state,
      result: ['FAILURE', 'ERROR', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(
        state,
      )
        ? 'failed'
        : state === 'SUCCESS'
          ? 'passed'
          : 'other',
    }
  })
}
const checkIdentity = z.object({
  number: z.number().int().positive(),
  url: z.string(),
  headRefOid: z.string().regex(/^[0-9a-f]{40}$/),
  statusCheckRollup: z.array(z.unknown()).nullable(),
})

// Keep the identity and results in one gh response so a force push between
// two separate reads cannot associate another commit's checks with this PR.
export async function readChecks(
  read: (args: string[]) => Promise<string>,
  repo: string,
  pull: number,
  head?: string,
): Promise<CheckResult[]> {
  const raw = await read([
    'pr',
    'view',
    String(pull),
    '--repo',
    'github.com/' + repo,
    '--json',
    'number,url,headRefOid,statusCheckRollup',
  ])
  let result: z.infer<typeof checkIdentity>
  try {
    result = checkIdentity.parse(JSON.parse(raw))
  } catch {
    throw Error('Could not verify check metadata. Refresh the repository and reload checks.')
  }
  if (
    result.number !== pull ||
    result.url.toLowerCase() !== 'https://github.com/' + repo.toLowerCase() + '/pull/' + pull ||
    (head && head !== result.headRefOid)
  )
    throw Error('Pull request or head changed. Refresh the repository and reload checks.')
  return checkResults(result)
}
export async function github(cwd: string, body: unknown) {
  const gh =
    process.platform === 'darwin' && existsSync('/opt/homebrew/bin/gh')
      ? '/opt/homebrew/bin/gh'
      : 'gh'
  return githubWithCli(cwd, body, { file: gh, env: process.env })
}

// Process configuration is supplied by trusted callers only, never by the request.
export async function githubWithCli(
  cwd: string,
  body: unknown,
  cli: { file: string; prefix?: string[]; env: NodeJS.ProcessEnv },
) {
  const input = githubRequest.parse(body)
  async function read(args: string[]) {
    try {
      const { stdout } = await execute(cli.file, [...(cli.prefix ?? []), ...args], {
        cwd,
        timeout: 22000,
        maxBuffer: 3500000,
        env: {
          ...cli.env,
          GH_PROMPT_DISABLED: '1',
          GH_HOST: 'github.com',
          GH_NO_UPDATE_NOTIFIER: '1',
          GH_PAGER: 'cat',
        },
      })
      return stdout
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT')
        throw Error('Install GitHub CLI and sign in with gh auth login.')
      if (args[0] === 'repo')
        throw Error('No GitHub remote found. Enter an owner/repository to connect.')
      throw Error(
        'GitHub could not load this view. Check gh auth status, repository access and response size.',
      )
    }
  }
  const repo =
    input.repo ||
    name.parse(
      (await read(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'])).trim(),
    )
  const selector = ['--repo', 'github.com/' + repo]
  if (input.item) return readItem(read, repo, input.item)
  if (input.workflow) return readRun(read, repo, input.workflow)
  if (input.run && input.attempt && input.head)
    return readJobs(read, { repo, run: input.run, attempt: input.attempt, head: input.head })
  if (input.reviews) return readReviewThreads(read, repo, input.reviews, input.head)
  if (input.checks) return readChecks(read, repo, input.checks, input.head)
  if (input.pull) return readPullPatch(read, repo, input.pull, input.head)
  const common = 'number,title,body,url,author,updatedAt,labels'
  const [issues, pulls, runs] = await Promise.all([
    read(['issue', 'list', ...selector, '--limit', '35', '--json', common + ',assignees']).catch(
      () => null,
    ),
    read([
      'pr',
      'list',
      ...selector,
      '--limit',
      '35',
      '--json',
      common + ',headRefName,headRefOid,baseRefName,isDraft,reviewDecision,additions,deletions',
    ]),
    listRuns(read, repo).catch(() => null),
  ])
  return {
    repo,
    issues: JSON.parse(issues || '[]'),
    pulls: JSON.parse(pulls),
    runs: runs ?? [],
    unavailable: [!issues && 'Issues', !runs && 'Actions'].filter(Boolean),
  } satisfies GitHubData
}
