import { useState } from 'react'
import { AlertTriangle, Globe, Braces, Terminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceTitle,
  TraceIcon,
} from '@/components/ui/trace'
import type { BrowserDiagnostic } from '../../shared/browser'

const icons = { network: Globe, exception: Braces, console: Terminal }
const filters = { all: 'All', network: 'Network', exception: 'Exceptions', console: 'Console' }
type Filter = keyof typeof filters
export function PreviewDiagnostics({ rows }: { rows: BrowserDiagnostic[] }) {
  const [filter, select] = useState<Filter>('all')
  const visible = rows.filter((row) => filter === 'all' || row.kind === filter).reverse()
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  return (
    <Trace className="border-t px-3 py-1.5">
      <TraceCollapsible>
        <TraceCollapsibleTrigger className="w-full" aria-label="Browser diagnostics">
          <TraceLine className="flex-1 text-xs">
            <TraceIcon>
              <AlertTriangle className="text-amber-400" />
            </TraceIcon>
            <TraceTitle className="shrink-0 text-foreground">
              {total} browser {total === 1 ? 'issue' : 'issues'}
            </TraceTitle>
            <span className="ml-auto truncate">{rows.at(-1)?.summary}</span>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <div
            role="group"
            aria-label="Filter browser issues"
            className="flex flex-wrap items-center gap-1 pb-1"
          >
            {(Object.keys(filters) as Filter[]).map((key) => (
              <Button
                key={key}
                size="xs"
                variant={filter === key ? 'secondary' : 'ghost'}
                aria-pressed={filter === key}
                onClick={() => select(key)}
              >
                {filters[key]}
              </Button>
            ))}
          </div>
          <ol
            aria-label="Recent browser issues"
            tabIndex={0}
            className="scroll-fade-y grid max-h-[min(23dvh,12rem)] overflow-y-auto text-xs"
          >
            {visible.map((row) => {
              const Icon = icons[row.kind]
              return (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border/50 py-1.5"
                >
                  <time
                    className="font-mono text-[11px] text-muted-foreground"
                    dateTime={new Date(row.at).toISOString()}
                  >
                    {new Date(row.at).toLocaleTimeString()}
                  </time>
                  <Icon className="size-3.5 text-muted-foreground" />
                  <span>{row.summary}</span>
                  {row.count > 1 && <span className="font-mono text-primary">×{row.count}</span>}
                  <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                    {row.location}
                  </span>
                </li>
              )
            })}
          </ol>
          {!visible.length && (
            <p className="py-2 text-xs text-muted-foreground">No matching issues.</p>
          )}
          <p className="pt-1 text-[11px] text-muted-foreground">
            Latest 40 groups since opening this preview. Messages and URLs omitted.
          </p>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
