import { ArrowUpRight, GitCompare, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { BranchTopic } from '../../shared/branchTopic'
import { copy } from '../transcript/copy'
import { shortRef } from '../workspace/branchFlow'
import { branchBody } from './branchDiscussion'
import { RepairHandoff } from './RepairHandoff'
import type { TeamPost } from '../../shared/contracts'
import './githubSource.css'

export function BranchSource({
  topic,
  body,
  inspect,
  repair,
}: {
  repair?: { post: TeamPost; posts: TeamPost[]; fix?: { id: string } }
  topic: BranchTopic
  body: string
  inspect?: (topic: BranchTopic) => void
}) {
  const generated = branchBody(topic, '')
  const note = body.endsWith(generated) ? body.slice(0, -generated.length).trimEnd() : body
  return (
    <>
      {note && (
        <div className="gh-team-message">
          <bdi>{note}</bdi>
        </div>
      )}
      <section className="gh-team-source" aria-label="Local branch review">
        <div className="flex flex-wrap items-center gap-1.5">
          <GitCompare className="size-3.5" />
          Committed changes
          <Button
            size="xs"
            variant="ghost"
            title="Copy head commit"
            onClick={() => copy(topic.head)}
          >
            <code>{topic.head.slice(0, 9)}</code>
            <Copy data-icon="inline-end" />
          </Button>
        </div>
        <strong>
          <bdi>{shortRef(topic.branch)}</bdi> → <bdi>{shortRef(topic.base)}</bdi>
        </strong>
        {topic.paths.length > 0 && (
          <div className="max-h-32 overflow-auto">
            {topic.paths.map((path) => (
              <code className="block" key={path}>
                <bdi>{path}</bdi>
              </code>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span>
            {topic.paths.length ? topic.paths.length + ' selected' : 'Entire branch'} · base{' '}
            {topic.tip.slice(0, 9)}
          </span>
          {inspect && (
            <Button size="xs" variant="outline" onClick={() => inspect(topic)}>
              View comparison
              <ArrowUpRight data-icon="inline-end" />
            </Button>
          )}
        </div>
        {repair && <RepairHandoff key={repair.post.id} topic={topic} {...repair} />}
      </section>
    </>
  )
}
