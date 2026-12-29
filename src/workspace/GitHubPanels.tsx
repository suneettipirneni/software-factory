import type { ReactNode } from 'react'
import { Copy, MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { runSource, type WorkItem } from '../../shared/github'
import { topicFor, topicUrl, type GitHubTopic } from '../../shared/githubTopic'
import { githubDiscussion, type ShareTarget } from '../team/githubDiscussion'
import { copy } from '../transcript/copy'
import { EditorSplit } from './EditorSplit'

type Props = { repo: string; kind: GitHubTopic['kind']; item: WorkItem; target: ShareTarget }
function Details({ repo, kind, item, target }: Props) {
  const topic = topicFor(repo, kind, item)
  const link = topic && githubDiscussion(target.project, topic, target.posts)
  const prior = link && 'latest' in link ? link.latest.github : undefined
  const head = item.headRefOid
  return (
    <aside className="gh-item-meta" aria-label="GitHub details">
      <section>
        <h3>Source</h3>
        <strong>
          {repo} #{item.number}
        </strong>
        <span>{item.author?.login ? '@' + item.author.login : 'Unknown author'}</span>
        <span>
          Updated{' '}
          {new Date(item.updatedAt).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          })}
        </span>
        {topic && (
          <Button size="xs" variant="outline" onClick={() => copy(topicUrl(topic))}>
            <Copy data-icon="inline-start" />
            Copy link
          </Button>
        )}
      </section>
      {head && (
        <section>
          <h3>Revision</h3>
          <span className="font-mono">
            {item.headRefName} → {item.baseRefName}
          </span>
          <Button
            size="xs"
            variant="outline"
            title={head}
            aria-label={'Copy PR head ' + head.slice(0, 12)}
            onClick={() => copy(head)}
          >
            <Copy data-icon="inline-start" />
            <code>{head.slice(0, 12)}</code>
          </Button>
        </section>
      )}
      {!!item.labels.length && (
        <section>
          <h3>Labels</h3>
          <div className="flex flex-wrap gap-1">
            {item.labels.map((l) => (
              <Badge variant="secondary" key={l.name}>
                {l.name}
              </Badge>
            ))}
          </div>
        </section>
      )}
      <section>
        <h3>Local Team</h3>
        <strong>{target.project}</strong>
        {prior && link && 'root' in link ? (
          <>
            <span>
              #{link.root.channel} · {link.replies} {link.replies === 1 ? 'reply' : 'replies'}
            </span>
            {prior.head && <code>Shared {prior.head.slice(0, 8)}</code>}
            <span>
              {link.phase === 'linked'
                ? 'Snapshot matches'
                : link.phase === 'older'
                  ? 'Refresh to see the latest revision'
                  : 'Changed since sharing'}
            </span>
          </>
        ) : (
          <span>{link?.phase === 'unavailable' ? 'Link unavailable' : 'No discussion yet'}</span>
        )}
      </section>
    </aside>
  )
}
export function GitHubPanels({
  single,
  children,
  ...props
}: Omit<Props, 'item'> & { item?: WorkItem; single: boolean; children: [ReactNode, ReactNode] }) {
  return (
    <EditorSplit name="github">
      {single && props.item ? <Details {...props} item={props.item} /> : children[0]}
      {children[1]}
    </EditorSplit>
  )
}

export function GitHubHistory({
  target,
  inspect,
  disabled,
}: {
  target: ShareTarget
  inspect: (url: string) => void
  disabled: boolean
}) {
  const threads = target.posts.filter(
    (p) => p.repo === target.project && (p.github || p.ci) && !p.parent && !p.assignment,
  )
  if (!threads.length) return null
  return (
    <section className="gh-history" aria-label="Team discussions">
      <h3>
        Team discussions <span>{target.project}</span>
      </h3>
      <div className="gh-history-list">
        {threads.reverse().map((post) => {
          const topic = post.github ?? post.ci!
          const ci = 'run' in topic
          const label =
            topic.repo +
            (ci ? ' · Run #' + topic.run + ' · Attempt ' + topic.attempt : ' #' + topic.number)
          const title = ci
            ? topic.name + ' · ' + topic.jobs.map((job) => job.name).join(', ')
            : topic.title
          return (
            <div key={post.id}>
              <Button size="sm" variant="ghost" onClick={() => target.open(post)}>
                <MessagesSquare data-icon="inline-start" />
                <span className="grid min-w-0 text-left">
                  <span className="truncate">
                    <bdi>{title}</bdi>
                  </span>
                  <small className="truncate">
                    {label} · #{post.channel}
                  </small>
                </span>
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={disabled}
                aria-label={'Load latest ' + label}
                onClick={() => inspect(ci ? runSource(topic) : topicUrl(topic))}
              >
                View latest
              </Button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
