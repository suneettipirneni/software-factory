import { GitPullRequest, GitPullRequestDraft, CircleX, ArrowDownWideNarrow } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Choice } from '../ui'
import type { WorkItem } from '../../shared/github'
import { decision, views, sorts, initialQueue, type QueueEvent, type PullRow } from './githubQueue'

export function ReviewSignal({ item }: { item: WorkItem }) {
  const label = decision(item)
  return (
    <span className="gh-review" data-decision={label}>
      {item.isDraft ? 'Draft · ' : ''}
      {label}
    </span>
  )
}

export function GitHubQueue({
  state,
  send,
  total,
  visible,
  current,
  busy,
}: {
  state: typeof initialQueue
  send: (event: QueueEvent) => void
  total: number
  visible: PullRow[]
  current?: WorkItem
  busy: boolean
}) {
  const changed =
    state.query || state.view !== initialQueue.view || state.sort !== initialQueue.sort
  return (
    <div className="gh-list gh-queue">
      <header>
        <Input
          aria-label="Search GitHub"
          type="search"
          disabled={busy}
          value={state.query}
          onChange={(e) => send({ type: 'filter', filters: { query: e.target.value } })}
          placeholder="Title, #PR, @author, label, branch…"
        />
        <div className="gh-queue-tools">
          <Choice
            label="Pull request view"
            options={[...views]}
            value={state.view}
            onChange={(v) => send({ type: 'filter', filters: { view: v as typeof state.view } })}
          />
          <ArrowDownWideNarrow aria-hidden />
          <Choice
            label="Sort pull requests"
            options={[...sorts]}
            value={state.sort}
            onChange={(v) => send({ type: 'filter', filters: { sort: v as typeof state.sort } })}
          />
        </div>
        <div className="gh-queue-count">
          <span role="status">
            {visible.length} of {total} loaded
          </span>
          {changed && (
            <Button
              disabled={busy}
              size="xs"
              variant="ghost"
              onClick={() => send({ type: 'reset' })}
            >
              Reset
            </Button>
          )}
        </div>
      </header>
      {visible.map(({ item, failures, sessions, team }) => {
        const Icon = item.isDraft ? GitPullRequestDraft : GitPullRequest
        const date = Date.parse(item.updatedAt)
        return (
          <button
            key={item.number}
            className="gh-pull-row"
            disabled={busy}
            aria-pressed={item === current}
            onClick={() => send({ type: 'select', item, visible: visible.map((row) => row.item) })}
          >
            <Icon aria-hidden />
            <span className="min-w-0 grow">
              <bdi>{item.title}</bdi>
              <small>
                <code>#{item.number}</code> · {item.author?.login || 'Unknown'}
                {Number.isFinite(date) && (
                  <time dateTime={item.updatedAt} title={new Date(date).toLocaleString()}>
                    {new Date(date).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                  </time>
                )}
              </small>
              <small className="gh-signals">
                <ReviewSignal item={item} />
                {!!failures.length && (
                  <span className="gh-failed">
                    <CircleX aria-hidden /> {failures.length} failed
                  </span>
                )}
                {!!sessions && (
                  <span>
                    {sessions} {sessions === 1 ? 'session' : 'sessions'}
                  </span>
                )}
                {team && <span>Team</span>}
              </small>
            </span>
          </button>
        )
      })}
      {!visible.length && (
        <p className="gh-empty">
          {total
            ? 'No matches. Reset the view or try fewer terms.'
            : 'No open pull requests in this repository.'}
        </p>
      )}
    </div>
  )
}
