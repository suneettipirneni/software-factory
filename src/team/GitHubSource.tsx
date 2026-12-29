import { Copy, CircleDot, GitPullRequest, ArrowUpRight } from 'lucide-react'
import { copy } from '../transcript/copy'
import { Button } from '@/components/ui/button'
import { shareParts } from './githubDiscussion'
import type { GitHubTopic } from '../../shared/githubTopic'
import './githubSource.css'

export function GitHubSource({
  topic,
  body,
  inspect,
}: {
  topic: GitHubTopic
  body: string
  inspect: (topic: GitHubTopic) => void
}) {
  const Icon = topic.kind === 'pull' ? GitPullRequest : CircleDot
  const label = topic.repo + ' #' + topic.number
  // Render imported text literally. No remote image loads, links or markdown controls.
  const { note, excerpt } = shareParts(topic, body)
  return (
    <>
      {note && (
        <div className="gh-team-message">
          <bdi>{note}</bdi>
        </div>
      )}
      <section className="gh-team-source" aria-label={'GitHub snapshot ' + label}>
        <div className="flex flex-wrap items-center gap-1.5">
          <Icon aria-hidden className="size-3.5 shrink-0" />
          <span>
            <bdi>{label}</bdi>
          </span>
          {topic.head && (
            <Button
              size="xs"
              variant="ghost"
              title={'Copy PR head ' + topic.head}
              aria-label={'Head ' + topic.head.slice(0, 8) + ' · Copy full PR head ' + topic.head}
              onClick={() => copy(topic.head!)}
            >
              <code>Head {topic.head.slice(0, 8)}</code>
              <Copy data-icon="inline-end" />
            </Button>
          )}
        </div>
        <bdi>{topic.title}</bdi>
        {excerpt && (
          <blockquote className="gh-team-message">
            <bdi>{excerpt}</bdi>
          </blockquote>
        )}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <time dateTime={topic.updatedAt}>
            Updated{' '}
            {new Date(topic.updatedAt).toLocaleString([], {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })}
          </time>
          <Button
            size="xs"
            variant="outline"
            title="Load latest GitHub details"
            onClick={() => inspect(topic)}
          >
            View latest in GitHub <ArrowUpRight data-icon="inline-end" />
          </Button>
        </div>
      </section>
    </>
  )
}
