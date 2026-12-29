import { useLayoutEffect, useEffectEvent, useReducer, useState } from 'react'
import { reviewTransition } from './githubWorkflow'
import {
  ArrowUpRight,
  ChevronRight,
  GitCommitHorizontal,
  MessagesSquare,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Empty, EmptyTitle } from '@/components/ui/empty'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { FieldSet, FieldLegend } from '@/components/ui/field'
import type { WorkItem, ReviewThread, ReviewSnapshot } from '../../shared/github'
import type { Draft } from './library'
import { request } from './storage'
import {
  filters,
  feedbackDraft,
  location,
  matchesReview,
  sameReview,
  selectionLimit,
  type ReviewFilter,
} from './githubFeedback'

function Discussion({
  thread,
  checked,
  disabled,
  toggle,
}: {
  thread: ReviewThread
  checked: boolean
  disabled: boolean
  toggle: () => void
}) {
  const label = location(thread)
  const first = thread.comments[0]
  const omitted = thread.totalComments - thread.comments.length
  return (
    <Collapsible className="gh-discussion" data-selected={checked}>
      <header>
        <Checkbox
          checked={checked}
          onCheckedChange={toggle}
          disabled={disabled || !first}
          aria-label={'Select ' + label}
        />
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" title={label} className="min-w-0 flex-1">
            <ChevronRight data-icon="inline-start" />
            <span className="flex-1 truncate text-left">{label}</span>
            <MessagesSquare aria-hidden />
            <span>
              {thread.totalComments} <span className="sr-only">comments</span>
            </span>
          </Button>
        </CollapsibleTrigger>
        <Badge variant={thread.resolved ? 'outline' : 'secondary'}>
          {thread.resolved ? 'Resolved' : 'Open'}
        </Badge>
        {thread.outdated && <Badge variant="outline">Outdated</Badge>}
      </header>
      <div className="gh-comment">
        {first ? (
          <>
            <strong>{first.author}</strong> {first.body}
          </>
        ) : (
          'Comment unavailable'
        )}
      </div>
      <CollapsibleContent>
        {omitted > 0 && (
          <small>{omitted} earlier replies omitted · See the full thread on GitHub</small>
        )}
        {thread.comments.slice(1).map((comment) => (
          <div className="gh-comment" key={comment.id}>
            <strong>{comment.author}</strong> {comment.body}
          </div>
        ))}
        {first?.url.startsWith('https://github.com/') && (
          <Button asChild variant="link" size="xs">
            <a href={first.url} target="_blank" rel="noreferrer">
              View on GitHub <ArrowUpRight data-icon="inline-end" />
            </a>
          </Button>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

// Mounted with a new key whenever the repository, PR or loaded revision changes.
export function GitHubThreads({
  repo,
  item,
  start,
  disabled,
}: {
  repo: string
  item: WorkItem
  start: (draft: Draft) => void
  disabled: boolean
}) {
  const [state, send] = useReducer(reviewTransition, { phase: 'idle' })
  const [filter, choose] = useState<ReviewFilter>('All')
  const pending = state.phase === 'loading' || state.phase === 'verifying'
  const data = 'data' in state ? state.data : undefined
  const ids = 'ids' in state ? state.ids : []
  const error = state.phase === 'failed' ? state.error : undefined
  const threads = data?.threads || []
  const rows = threads.filter((t) => matchesReview(t, filter))
  const openDraft = useEffectEvent(start)

  useLayoutEffect(() => {
    if (state.phase !== 'loading' && state.phase !== 'verifying') return
    let active = true
    const head = item.headRefOid || (state.phase === 'loading' ? state.head : state.data.head)
    void request<ReviewSnapshot>('github', { repo, reviews: item.number, head })
      .then((result) => {
        if (!active) return
        if (!sameReview(result, repo, item))
          throw Error('This pull request changed. Refresh the repository.')
        if (state.phase === 'verifying') {
          openDraft(feedbackDraft(state.data, result, state.ids))
          send({ type: 'verified', request: state })
        } else {
          choose('All')
          send({ type: 'loaded', request: state, data: result })
        }
      })
      .catch((error) => {
        if (active)
          send({
            type: 'failed',
            request: state,
            error: error instanceof Error ? error.message : 'Unable to load review threads.',
          })
      })
    // Unmount on PR/revision changes must cancel draft opening as well as state writes.
    return () => {
      active = false
    }
  }, [state, repo, item])
  return (
    <Collapsible
      className="gh-feedback-root"
      onOpenChange={(next) => {
        if (next && !data) send({ type: 'load' })
      }}
    >
      <CollapsibleTrigger asChild>
        <Button variant="outline" disabled={disabled || pending}>
          <MessagesSquare data-icon="inline-start" />
          {state.phase === 'loading' ? 'Loading threads…' : 'Review threads'}
          {data && <Badge variant="secondary">{data.total}</Badge>}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent asChild>
        <section className="gh-feedback" aria-label="Review feedback" aria-busy={pending}>
          {error && (
            <Alert>
              <AlertDescription>{error}</AlertDescription>
              <Button
                variant="outline"
                size="xs"
                disabled={disabled || pending}
                onClick={() => send({ type: 'load' })}
              >
                Retry
              </Button>
            </Alert>
          )}
          {data && (
            <>
              <header>
                <div className="gh-feedback-filters">
                  <ToggleGroup
                    type="single"
                    size="sm"
                    spacing={0}
                    value={filter}
                    aria-label="Filter threads"
                    onValueChange={(v) => {
                      const f = filters.find((name) => name === v)
                      if (f) choose(f)
                    }}
                  >
                    {filters.map((f) => (
                      <ToggleGroupItem value={f} key={f}>
                        {f} {threads.filter((t) => matchesReview(t, f)).length}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title="Reload threads"
                    aria-label="Reload threads"
                    disabled={disabled || pending}
                    onClick={() => send({ type: 'load' })}
                  >
                    <RefreshCw />
                  </Button>
                </div>
                <div className="gh-feedback-actions">
                  <span title={data.head}>
                    <GitCommitHorizontal size={14} aria-hidden />{' '}
                    <code>{data.head.slice(0, 8)}</code>
                  </span>
                  {!!ids.length && (
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => send({ type: 'clear' })}
                    >
                      Clear
                    </Button>
                  )}
                  <Button
                    size="sm"
                    disabled={!ids.length || pending || disabled}
                    onClick={() => send({ type: 'verify' })}
                  >
                    {state.phase === 'verifying' ? 'Checking feedback…' : 'Draft selected feedback'}
                    {ids.length > 0 && ' (' + ids.length + ')'}
                  </Button>
                </div>
              </header>
              {data.truncated && (
                <Alert>
                  <AlertDescription>
                    Partial results. Filters cover {threads.length} of {data.total} threads. Open
                    the PR on GitHub for all discussions.
                  </AlertDescription>
                </Alert>
              )}
              {ids.length === selectionLimit && (
                <small>Eight selected. Deselect a thread to add another.</small>
              )}
              {ids.some((id) => !rows.some((t) => t.id === id)) && (
                <small>Selection includes threads outside the current filter.</small>
              )}
              {rows.length ? (
                <FieldSet className="gap-0">
                  <FieldLegend className="sr-only">Choose feedback for a local draft</FieldLegend>
                  {rows.map((thread) => {
                    const checked = ids.includes(thread.id)
                    return (
                      <Discussion
                        key={thread.id}
                        thread={thread}
                        checked={checked}
                        disabled={pending || (!checked && ids.length >= selectionLimit)}
                        toggle={() => send({ type: 'toggle', id: thread.id })}
                      />
                    )
                  })}
                </FieldSet>
              ) : (
                <Empty>
                  <EmptyTitle>
                    {data.total ? 'No matching threads' : 'No review threads'}
                  </EmptyTitle>
                </Empty>
              )}
            </>
          )}
        </section>
      </CollapsibleContent>
    </Collapsible>
  )
}
