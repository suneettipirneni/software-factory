import { GitHubDraft, GitHubSessions } from './GitHubSessions'
import { relatedSessions, type SessionIndex } from './githubSessionLinks'
import type { Task } from '../tasks/types'
import { useReducer } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import { MessageResponse } from '@/components/ai-elements/message'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Choice } from '../ui'
import { GitHubPanels } from './GitHubPanels'
import { GitHubDiscussion } from './GitHubDiscussion'
import type { ShareTarget } from '../team/githubDiscussion'
import type { WorkItem } from '../../shared/github'
import type { Draft } from './library'
import {
  initialTriage,
  investigation,
  issueLimit,
  labels,
  matchingIssues,
  owners,
  triage,
} from './issueSelection'
import './issueTriage.css'

type Props = {
  single: boolean
  share: ShareTarget
  sessions: SessionIndex
  show: (task: Task) => void
  repo: string
  issues: WorkItem[]
  disabled: boolean
  start: (draft: Draft) => void
}
export function IssueTriage({
  single,
  share,
  repo,
  issues,
  disabled,
  start,
  sessions,
  show,
}: Props) {
  const [state, send] = useReducer(triage, initialTriage)
  const numbers = state.phase === 'selecting' ? state.numbers : []
  const selected = issues.filter((i) => numbers.includes(i.number))
  const rows = matchingIssues(issues, state)
  const hidden = selected.filter((i) => !rows.some((r) => r.number === i.number)).length
  const active = rows.find((i) => i.number === state.active) ?? rows[0]
  const related = relatedSessions(sessions, repo, 'issues', active ? [active.number] : [])
  const batch = relatedSessions(sessions, repo, 'issues', numbers)
  const tags = [...new Set(issues.flatMap(labels))].sort()
  const logins = [...new Set(issues.flatMap(owners))].sort()
  return (
    <div className="gh-grid gh-triage">
      <GitHubPanels single={single} repo={repo} item={active} kind="issues" target={share}>
        <div className="gh-list">
          <Input
            aria-label="Search GitHub"
            type="search"
            placeholder="Title, #issue, @assignee…"
            value={state.search}
            onChange={(e) => send({ type: 'filter', filters: { search: e.target.value } })}
          />
          <div className="issue-filters">
            <Choice
              label="Issue label"
              options={['All labels', ...tags.map((t) => '# ' + t)]}
              value={state.label ? '# ' + state.label : 'All labels'}
              onChange={(v) =>
                send({ type: 'filter', filters: { label: v === 'All labels' ? '' : v.slice(2) } })
              }
            />
            <Choice
              label="Issue assignee"
              options={['All owners', 'Unassigned', ...logins.map((l) => '@' + l)]}
              value={
                state.assignee === '-'
                  ? 'Unassigned'
                  : state.assignee
                    ? '@' + state.assignee
                    : 'All owners'
              }
              onChange={(v) =>
                send({
                  type: 'filter',
                  filters: {
                    assignee: v === 'All owners' ? '' : v === 'Unassigned' ? '-' : v.slice(1),
                  },
                })
              }
            />
          </div>
          <div className="issue-tally">
            <span>
              {rows.length} of {issues.length} loaded
            </span>
            {(state.search || state.label || state.assignee) && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  send({ type: 'filter', filters: { search: '', assignee: '', label: '' } })
                }
              >
                Reset filters
              </Button>
            )}
          </div>
          {rows.map((i) => {
            const checked = numbers.includes(i.number)
            return (
              <div className="issue-row" key={i.number}>
                <Checkbox
                  checked={checked}
                  disabled={disabled || (!checked && numbers.length >= issueLimit)}
                  aria-label={'Select issue #' + i.number}
                  onCheckedChange={() => send({ type: 'toggle', number: i.number })}
                />
                <button
                  aria-pressed={active === i}
                  onClick={() => send({ type: 'inspect', number: i.number })}
                >
                  <span>
                    <span className="line-clamp-2" title={i.title}>
                      {i.title}
                    </span>
                    <small>
                      #{i.number} ·{' '}
                      {owners(i)
                        .map((l) => '@' + l)
                        .join(', ') || 'Unassigned'}
                    </small>
                  </span>
                </button>
              </div>
            )
          })}
          {!rows.length && <p>No matching open issues</p>}
        </div>
        <article>
          {disabled && <p role="status">Connect or refresh {repo} before preparing a brief.</p>}
          {selected.length > 0 && (
            <section className="issue-selection">
              <div className="flex flex-wrap gap-1 items-center">
                <strong>
                  {selected.length}/{issueLimit} selected
                </strong>
                {hidden > 0 && (
                  <span className="text-xs text-muted-foreground" role="status">
                    {hidden} outside filter
                  </span>
                )}
                {selected.map((i) => (
                  <Button
                    key={i.number}
                    size="xs"
                    variant="secondary"
                    aria-label={'Remove issue #' + i.number}
                    title={i.title}
                    onClick={() => send({ type: 'toggle', number: i.number })}
                  >
                    #{i.number}
                    <X />
                  </Button>
                ))}
                <Button size="xs" variant="ghost" onClick={() => send({ type: 'clear' })}>
                  Clear
                </Button>
              </div>
              {batch.matched.length > 0 && (
                <small role="status">
                  Already linked: {batch.matched.map((n) => '#' + n).join(', ')}
                </small>
              )}
              <GitHubDraft
                related={batch}
                batch={numbers}
                show={show}
                size="sm"
                disabled={disabled}
                draft={() => start(investigation(repo, selected))}
              >
                Draft investigation
              </GitHubDraft>
            </section>
          )}
          {active && (
            <>
              <header className="gh-item-title">
                <h2>{active.title}</h2>
                <a
                  href={'https://github.com/' + repo + '/issues/' + active.number}
                  target="_blank"
                  rel="noreferrer"
                >
                  #{active.number} · Open on GitHub <ArrowUpRight />
                </a>
              </header>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                Opened by {active.author?.login || 'Unknown'} ·{' '}
                {owners(active)
                  .map((l) => '@' + l)
                  .join(', ') || 'Unassigned'}
                {labels(active).map((l) => (
                  <Badge variant="secondary" key={l}>
                    {l}
                  </Badge>
                ))}
              </div>
              <GitHubSessions related={related} show={show} />
              <div className="gh-actions flex flex-wrap gap-2">
                <GitHubDraft
                  related={related}
                  show={show}
                  size="sm"
                  disabled={disabled}
                  variant={selected.length ? 'outline' : 'default'}
                  draft={() => start(investigation(repo, [active]))}
                >
                  Create issue draft
                </GitHubDraft>
                <GitHubDiscussion
                  target={share}
                  repo={repo}
                  item={active}
                  kind="issues"
                  disabled={disabled}
                />
              </div>
              <MessageResponse components={{ img: () => null }} mode="static">
                {active.body || 'No description.'}
              </MessageResponse>
            </>
          )}
        </article>
      </GitHubPanels>
    </div>
  )
}
