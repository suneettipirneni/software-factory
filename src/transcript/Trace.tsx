import {
  Check,
  CircleAlert,
  Copy,
  FileText,
  LoaderCircle,
  Search,
  Terminal,
  Workflow,
} from 'lucide-react'
import {
  Trace as TraceRoot,
  TraceCollapsible as Collapsible,
  TraceCollapsibleTrigger as CollapsibleTrigger,
  TraceCollapsibleContent as CollapsibleContent,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
} from '@/components/ui/trace'
import { Button } from '@/components/ui/button'
import type { Entry } from '../tasks/types'
import { copy } from './copy'

function running(e: Entry) {
  return e.toolState === 'input-available' || e.toolState === 'input-streaming'
}
function label(e: Entry) {
  return e.text
    .replace(/^Run\s+/, '')
    .replace(/^\S*\/(?:ba|z|fi)?sh -\w+c /, '')
    .replace(/^(['"])(.*)\1$/s, '$2')
}
export function Step({ entry, expanded = false }: { entry: Entry; expanded?: boolean }) {
  const command = label(entry)
  const active = running(entry)
  const failed = entry.toolState === 'output-error'
  const Icon = /^(Read|cat)\b/.test(command)
    ? FileText
    : /^(Search|rg|grep|find)\b/.test(command)
      ? Search
      : Terminal
  return (
    <Collapsible className="tool" defaultOpen={expanded}>
      <CollapsibleTrigger className="trace-line" title={entry.text}>
        <TraceLine status={active ? 'running' : failed ? 'error' : undefined}>
          <TraceIcon>
            <Icon />
          </TraceIcon>
          <TraceTitle>{command}</TraceTitle>
          {entry.durationMs != null && (
            <TraceDescription>
              {entry.durationMs < 1000
                ? entry.durationMs + ' ms'
                : (entry.durationMs / 1000).toFixed(1) + 's'}
            </TraceDescription>
          )}
          {active ? (
            <LoaderCircle className="motion-safe:animate-spin" aria-label="Running" />
          ) : failed ? (
            <CircleAlert className="text-red-300" aria-label="Failed" />
          ) : entry.toolState === 'output-available' ? (
            <Check className="text-emerald-300" aria-label="Succeeded" />
          ) : null}
        </TraceLine>
      </CollapsibleTrigger>
      <CollapsibleContent className="trace-detail">
        <div className="output">
          <div className="flex items-center gap-1">
            <code>{entry.text}</code>
            <Button
              title="Copy command"
              size="icon-xs"
              variant="ghost"
              onClick={() => copy(command)}
            >
              <Copy />
            </Button>
          </div>
          <pre tabIndex={0}>{entry.detail || (active ? 'Running…' : 'No output recorded')}</pre>
          {entry.detail && (
            <Button size="xs" variant="ghost" onClick={() => copy(entry.detail!)}>
              <Copy />
              Copy output
            </Button>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

// Preserve the first step's disclosure when another command arrives in the same burst.
export function Trace({ entries, search }: { entries: Entry[]; search: boolean }) {
  const failures = entries.filter((e) => e.toolState === 'output-error').length
  const active = entries.some(running)
  const count = entries.length
  return (
    <TraceRoot>
      <Collapsible className="trace" defaultOpen>
        {count > 1 && (
          <CollapsibleTrigger className="trace-line trace-summary">
            <TraceLine>
              <TraceIcon>
                <Workflow />
              </TraceIcon>
              <TraceTitle>
                {active ? 'Working through' : 'Ran'} {count} steps
              </TraceTitle>
              {failures > 0 && <span className="text-red-300">{failures} failed</span>}
            </TraceLine>
          </CollapsibleTrigger>
        )}
        <CollapsibleContent className={count > 1 ? 'trace-detail' : 'trace-single'}>
          {entries.map((entry, i) => (
            <Step key={i} entry={entry} expanded={search} />
          ))}
        </CollapsibleContent>
      </Collapsible>
    </TraceRoot>
  )
}
