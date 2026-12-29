import { ChevronDown, GitBranch } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { RepairContext } from '../../shared/repairs'
import { branchContext } from '../../shared/branchTopic'
import { shortRef } from '../workspace/branchFlow'

export function RepairDetails({ repair }: { repair: RepairContext }) {
  const { topic, branch, replies } = repair
  return (
    <Collapsible className="min-w-0 rounded-lg border">
      <CollapsibleTrigger asChild>
        <Button variant="ghost" type="button" size="sm" className="w-full min-w-0 justify-start">
          <GitBranch data-icon="inline-start" />
          <span className="truncate">{branch}</span>
          <Badge variant="secondary">
            {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
          </Badge>
          <ChevronDown className="ml-auto" data-icon="inline-end" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div
          className="grid max-h-52 gap-2 overflow-auto border-t px-3 py-2 text-xs wrap-anywhere"
          role="region"
          tabIndex={0}
          aria-label="Repair context"
        >
          <p>
            From <bdi>{shortRef(topic.branch)}</bdi> at <code>{topic.head}</code> against{' '}
            <bdi>{shortRef(topic.base)}</bdi> at <code>{topic.tip}</code> · merge base{' '}
            <code>{topic.ancestor}</code>
          </p>
          {topic.paths.length ? (
            topic.paths.map((path) => <code key={path}>{branchContext(path)}</code>)
          ) : (
            <span>Entire branch comparison</span>
          )}
          {replies.map((r) => (
            <blockquote key={r.id} className="border-l-2 pl-2">
              <strong>
                <bdi>{r.author}</bdi>
              </strong>
              <p className="whitespace-pre-wrap">
                <bdi>{r.body}</bdi>
              </p>
            </blockquote>
          ))}
          <p className="text-muted-foreground">
            The team receives this snapshot as quoted context. Changes stay local for review.
          </p>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
