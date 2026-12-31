import { useReducer } from 'react'
import { MessagesSquare, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Portrait } from '../workspace/Crew'
import { agentRole } from '../tasks/identity'
import type { Plan } from './discussion'
import { selection, type ThreadContext } from './threadAsk'

export function AskBar({
  trigger,
  queued,
  plan,
  context,
  send,
}: {
  trigger: React.RefObject<HTMLButtonElement | null>
  queued: boolean
  plan: Plan
  context?: ThreadContext
  send: (plan: Plan) => void
}) {
  const [state, dispatch] = useReducer(selection, { phase: 'automatic' })
  if (context?.phase === 'unavailable')
    return (
      <div role="status" className="team-direction">
        {context.reason} Post stays local.
      </div>
    )
  const current = context?.brief
  const saved = state.phase === 'chosen' ? state : undefined
  const changed = !!saved && JSON.stringify(current) !== JSON.stringify(saved.brief)
  const messages = current?.messages.filter((m) => !saved?.excluded.includes(m.id))
  const label = plan.speakers.length > 1 ? 'Ask both' : current ? 'Ask in thread' : 'Ask in channel'
  return (
    <div className="team-direction team-ask">
      <span className="flex shrink-0 -space-x-1" aria-hidden>
        {plan.speakers.map(({ agent }) => (
          <Portrait key={agent.id} name={agentRole(agent)} />
        ))}
      </span>
      <span className="min-w-0 flex-1 truncate" role="status">
        <strong className="text-foreground">
          {plan.speakers.map((s) => s.agent.name).join(' → ')}
        </strong>
        <span className="block truncate">
          {changed
            ? 'Thread changed'
            : 'Read-only · ' + (plan.limit === 1 ? '1 turn' : 'Until resolved')}
        </span>
      </span>
      <span className="team-local-hint">
        {current ? 'Enter reviews context' : queued ? 'Enter queues' : 'Enter sends'}
      </span>
      {current && messages && (
        <Popover
          onOpenChange={(open) => {
            if (open) dispatch({ type: 'preview', brief: current })
          }}
        >
          <PopoverTrigger asChild>
            <Button ref={trigger} size="sm" title="Review thread context">
              <MessagesSquare />
              {label}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            collisionPadding={8}
            aria-label="Thread context"
            className="w-[min(22rem,calc(100vw-16px))] max-h-[var(--radix-popover-content-available-height)] overflow-auto gap-2 p-2"
          >
            <div className="flex items-center justify-between px-1">
              <strong className="text-sm">Thread context</strong>
              <span className="text-xs text-muted-foreground">{messages.length} included</span>
            </div>
            {changed ? (
              <div role="alert" className="grid gap-2 p-2 text-xs">
                The conversation changed. Reload the excerpts and check your selection.
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => dispatch({ type: 'refresh', brief: current })}
                >
                  <RefreshCw />
                  Reload excerpts
                </Button>
              </div>
            ) : (
              <>
                <p className="px-1 text-xs text-muted-foreground">
                  The original post and selected replies go to{' '}
                  {plan.limit === 1 ? 'this agent' : 'both agents'}.{' '}
                  {context.omitted > 0 && context.omitted + ' other replies omitted.'}
                </p>
                <div className="max-h-[min(48dvh,24rem)] overflow-auto">
                  {current.messages.map((m, i) => (
                    <label
                      key={m.id}
                      className="flex items-start gap-2 rounded-md p-2 text-xs hover:bg-muted"
                    >
                      <Checkbox
                        aria-label={
                          i ? 'Include reply ' + i + ' from ' + m.author : 'Original post'
                        }
                        disabled={!i || m.id === current.focus}
                        checked={messages.includes(m)}
                        onCheckedChange={() =>
                          dispatch({ type: 'toggle', brief: current, id: m.id })
                        }
                      />
                      <span className="min-w-0">
                        <strong className="block truncate">
                          {m.author}
                          {m.id === current.focus ? ' · Replying to' : ''}
                          {m.clipped ? ' · excerpt' : ''}
                        </strong>
                        <span className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                          {m.body}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
                <Button
                  size="sm"
                  disabled={!saved}
                  onClick={() => send({ ...plan, thread: { ...current, messages } })}
                >
                  <MessagesSquare />
                  Send to {plan.speakers.map((s) => s.agent.name).join(' → ')}
                </Button>
              </>
            )}
          </PopoverContent>
        </Popover>
      )}
      {!current && (
        <Button ref={trigger} size="sm" onClick={() => send(plan)}>
          <MessagesSquare />
          {label}
        </Button>
      )}
    </div>
  )
}
