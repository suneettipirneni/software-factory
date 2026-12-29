import type { GitHubData, GitHubItemSelector } from '../../shared/github.ts'
import { canonicalLink } from './githubSessionLinks.ts'

export type WorkflowSelector = { run: number; attempt?: number }
export type GitHubQuery = { repo?: string; item?: GitHubItemSelector; workflow?: WorkflowSelector }
type Target =
  | { phase: 'repository'; query: { repo?: string } }
  | { phase: 'item'; query: { repo: string; item: GitHubItemSelector } }
  | { phase: 'workflow'; query: { repo: string; workflow: WorkflowSelector } }
  | { phase: 'invalid' }

// Parse literal GitHub paths. Only structured selectors reach gh, never input URLs.
export function githubTarget(input: string): Target {
  const text = input.trim()
  if (!text) return { phase: 'repository', query: {} }
  const runLink =
    /^(?:https:\/\/github\.com\/)?([a-z0-9][\w-]{0,38}\/[a-z0-9_.-]{1,100})\/actions\/runs\/([1-9]\d{0,15})(?:\/attempts\/([1-9]\d{0,15}))?\/?$/i.exec(
      text,
    )
  if (runLink) {
    const repo = runLink[1]
    const run = Number(runLink[2])
    const attempt = runLink[3] && Number(runLink[3])
    if (
      ['.', '..'].includes(repo.split('/')[1]) ||
      !Number.isSafeInteger(run) ||
      (attempt && !Number.isSafeInteger(attempt))
    )
      return { phase: 'invalid' }
    return { phase: 'workflow', query: { repo, workflow: attempt ? { run, attempt } : { run } } }
  }
  const match =
    /^(?:https:\/\/github\.com\/)?([a-z0-9][\w-]{0,38}\/[a-z0-9_.-]{1,100})(?:\/(issues|pull)\/([1-9]\d{0,9}))?\/?$/i.exec(
      text,
    )
  if (!match || ['.', '..'].includes(match[1].split('/')[1])) return { phase: 'invalid' }
  const repo = match[1]
  if (!match[2]) return { phase: 'repository', query: { repo } }
  const number = Number(match[3])
  if (number > 2147483647) return { phase: 'invalid' }
  return {
    phase: 'item',
    query: {
      repo,
      item: { kind: match[2].toLowerCase() === 'issues' ? 'issues' : 'pull', number },
    },
  }
}

export function targetLabel(repo: string, item?: GitHubItemSelector, workflow?: WorkflowSelector) {
  if (workflow)
    return (
      'https://github.com/' +
      repo +
      '/actions/runs/' +
      workflow.run +
      (workflow.attempt ? '/attempts/' + workflow.attempt : '')
    )
  return item ? canonicalLink(repo, item.kind, item.number) : repo
}

// Do not allow a late or mismatched single-run response to select the first
// row of a repository listing and then fetch its jobs.
export function verifyRunResponse(query: GitHubQuery, data: GitHubData) {
  if (!query.workflow) return
  const { run, attempt } = query.workflow
  const selected = data.runs[0]
  if (
    !query.repo ||
    data.repo.toLowerCase() !== query.repo.toLowerCase() ||
    data.runs.length !== 1 ||
    selected.repo.toLowerCase() !== query.repo.toLowerCase() ||
    selected.run !== run ||
    !Number.isSafeInteger(selected.attempt) ||
    selected.attempt < 1 ||
    (attempt !== undefined && attempt !== selected.attempt) ||
    !/^[0-9a-f]{40}$/.test(selected.head) ||
    data.issues.length ||
    data.pulls.length
  )
    throw Error('GitHub returned a different workflow run. Check the URL and try again.')
}
