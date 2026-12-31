import { useProjectWork } from '../production/ProjectWork'
import { sessionCode } from '../../shared/sessionCode'
import {
  ClipboardCheck,
  FileSearch,
  GitCompareArrows,
  ChevronDown,
  MessageCircleQuestion,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import type { Inbox } from './Inbox'
import type { Update } from './feed'
import type { Waiting } from './waiting'
import './waiting.css'

const requests = {
  revision: { icon: RotateCcw, label: 'Revision' },
  review: { icon: ClipboardCheck, label: 'Review' },
  retry: { icon: RotateCcw, label: 'Retry' },
  inspect: { icon: FileSearch, label: 'Inspect' },
  answer: { icon: MessageCircleQuestion, label: 'Question' },
  approval: { icon: ShieldCheck, label: 'Approval' },
  resume: { icon: RotateCcw, label: 'Retry' },
  extend: { icon: RotateCcw, label: 'Cycle limit' },
}
export function WaitingForYou({
  inbox,
  items,
  open,
}: {
  inbox: Inbox
  items: Waiting[]
  open: (post: Update) => void
}) {
  const { openItem } = useProjectWork()
  const requestsToShow = [...items, ...inbox.comparisons.requests]
  if (!requestsToShow.length) return null
  return (
    <Collapsible defaultOpen className="team-waiting" role="region" aria-label="Waiting on you">
      <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-foreground hover:bg-muted">
        <ChevronDown className="size-3.5! text-muted-foreground transition-transform group-data-[state=closed]:-rotate-90" />
        Waiting on you
        <span className="ml-auto rounded bg-amber-400/10 px-1.5 text-[11px] tabular-nums text-amber-300">
          {requestsToShow.length}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="grid max-h-56 gap-0.5 overflow-y-auto">
          {requestsToShow.map((request) => {
            const { kind, title, detail, post } = request
            const { icon: Icon, label } =
              request.kind === 'comparison'
                ? { icon: GitCompareArrows, label: request.label }
                : requests[request.kind]
            const caption =
              kind === 'comparison'
                ? 'Goal'
                : kind === 'answer' && post.task !== undefined
                  ? sessionCode(post.task)
                  : label
            return (
              <Tooltip
                key={request.kind === 'comparison' ? 'comparison-' + request.id : post.id}
                delayDuration={350}
              >
                <TooltipTrigger asChild>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-current={
                      kind !== 'comparison' && inbox.location?.focus === post.id
                        ? 'location'
                        : undefined
                    }
                    aria-label={[label, title, caption !== label ? caption : null, detail]
                      .filter(Boolean)
                      .join(' · ')}
                    className="waiting-request"
                    onClick={() =>
                      request.kind === 'comparison' && !request.question
                        ? openItem(request.decision)
                        : open(post)
                    }
                  >
                    <Icon className="mt-0.5 size-3.5! shrink-0 text-amber-300" />
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="flex min-w-0 items-baseline gap-1">
                        <span className="truncate font-medium">{title}</span>
                        <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                          {caption}
                        </span>
                      </span>
                      <span className="line-clamp-2 text-xs font-normal text-muted-foreground wrap-anywhere">
                        {kind === 'comparison' ? label + ' · ' : ''}
                        {detail}
                      </span>
                    </span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right" className="grid max-w-72 gap-1 wrap-anywhere">
                  <strong>
                    {title} · #{post.channel}
                  </strong>
                  <span className="line-clamp-6">{detail}</span>
                </TooltipContent>
              </Tooltip>
            )
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
