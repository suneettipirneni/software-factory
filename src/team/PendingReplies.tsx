import { ChevronDown, CircleAlert, Clock3, Pause } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Button } from '@/components/ui/button'
import { InlineExcerpt } from './InlineExcerpt'
import type { ReplyItem } from './replyStatus'
import type { Location } from './feed'
import './waiting.css'

const states = {
  queued: { icon: Clock3, label: 'Queued' },
  paused: { icon: Pause, label: 'Paused' },
  uncertain: { icon: CircleAlert, label: 'Unconfirmed' },
}

export function PendingReplies({
  items,
  visit,
  focus,
}: {
  items: ReplyItem[]
  visit: (location: Location) => void
  focus?: string
}) {
  if (!items.length) return null
  return (
    <Collapsible defaultOpen className="team-waiting" role="region" aria-label="Pending replies">
      <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium hover:bg-muted">
        <ChevronDown className="size-3.5! text-muted-foreground transition-transform group-data-[state=closed]:-rotate-90" />
        Pending replies
        <span className="ml-auto tabular-nums text-muted-foreground">{items.length}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="grid max-h-48 gap-0.5 overflow-auto scroll-fade-y">
          {items.map(({ post, name, location, phase }) => {
            const { icon: Icon, label } = states[phase]
            const channel = post.channel.startsWith('@') ? 'DM' : '#' + post.channel
            return (
              <Button
                key={post.id}
                variant="ghost"
                size="sm"
                className="waiting-request"
                aria-current={post.id === focus ? 'location' : undefined}
                aria-label={[label, name, channel, post.body.slice(0, 120)].join(' · ')}
                onClick={() => visit(location)}
              >
                <Icon
                  className={
                    'mt-0.5 size-3.5! shrink-0 ' +
                    (phase === 'queued' ? 'text-muted-foreground' : 'text-amber-300')
                  }
                />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex min-w-0 items-baseline gap-1">
                    <span className="truncate">
                      {name} · {channel}
                    </span>
                    <span className="ml-auto text-[10px] text-muted-foreground">{label}</span>
                  </span>
                  <span className="truncate font-normal text-muted-foreground">
                    <InlineExcerpt text={post.body.slice(0, 140)} />
                  </span>
                </span>
              </Button>
            )
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
