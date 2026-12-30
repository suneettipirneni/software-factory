import { ListChecks } from 'lucide-react'
import {
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
} from '@/components/ui/trace'
import type { Duty } from '../../shared/loops'

export function StageAssignment({ duty, checks }: { duty: Duty; checks: string[] }) {
  return (
    <div
      className="grid min-w-0 gap-1 text-[13px] leading-5 wrap-anywhere"
      aria-label="Stage assignment"
    >
      <span>{duty.text}</span>
      <TraceCollapsible>
        <TraceCollapsibleTrigger className="text-xs font-medium text-muted-foreground">
          <ListChecks className="size-3.5" />
          {duty.checks.length === 1 ? 'Assigned check' : 'Assigned checks'} ·{' '}
          {duty.checks.join(', ')}
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <div
            className="scroll-fade-y grid max-h-36 gap-1 overflow-y-auto py-1 text-xs"
            tabIndex={0}
          >
            {duty.checks.map((n) => (
              <div key={n} className="grid grid-cols-[2ch_minmax(0,1fr)] gap-2">
                <span className="text-right font-mono text-muted-foreground">{n}</span>
                <span>{checks[n - 1]}</span>
              </div>
            ))}
          </div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </div>
  )
}
