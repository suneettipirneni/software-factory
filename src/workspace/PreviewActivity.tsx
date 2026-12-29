import { useId } from 'react'
import { Bot, MousePointer2 } from 'lucide-react'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace'
import type { Preview } from '../../shared/browser'

export function PreviewActivity({ page }: { page: Preview }) {
  const summary = useId()
  const Control = page.controlled ? Bot : MousePointer2
  const events = page.events
  return (
    <Trace className="border-t px-3 py-1.5">
      <TraceCollapsible>
        <TraceCollapsibleTrigger
          className="w-full"
          aria-label="Browser activity"
          aria-describedby={summary}
        >
          <TraceLine id={summary} className="flex-1 text-xs">
            <TraceIcon>
              <Control />
            </TraceIcon>
            <TraceTitle className="shrink-0 text-foreground">
              {page.controlled ? 'Codex controls the preview' : 'You control the preview'}
            </TraceTitle>
            <span className="ml-auto truncate">{events.at(-1)}</span>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="max-h-[min(24dvh,12rem)] overflow-y-auto">
          <ol tabIndex={0} aria-label="Recent browser actions" className="grid gap-1">
            {events
              .slice()
              .reverse()
              .map((event, index) => (
                <li key={events.length - index} className="flex items-center gap-2 text-xs">
                  {event.startsWith('Codex ·') ? (
                    <Bot className="size-3 shrink-0 text-primary" aria-hidden />
                  ) : (
                    <MousePointer2 className="size-3 shrink-0" aria-hidden />
                  )}
                  <span className="min-w-0 break-all">{event}</span>
                </li>
              ))}
          </ol>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
