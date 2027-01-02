import { WorkBot } from './WorkBot'
import { useLayoutEffect, useRef } from 'react'
import { animate, useReducedMotion } from 'motion/react'
import { Check, ChevronRight, CircleAlert, ListTree, Terminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { Step } from './traceSteps'
import { MessageTime } from './MessageTime'

export function ChatTrace({
  steps,
  inspect,
  active,
}: {
  steps: Step[]
  active?: boolean
  inspect?: () => void
}) {
  const latest = steps.at(-1)
  const label = useRef<HTMLSpanElement>(null)
  const reduced = useReducedMotion()
  const signature = JSON.stringify([steps.length, latest])
  const previous = useRef(signature)
  useLayoutEffect(() => {
    const changed = signature !== previous.current
    previous.current = signature
    const el = label.current
    if (!changed || !el || reduced || el.closest('[data-motion="off"]')) return
    const motion = animate(
      el,
      { opacity: [0.2, 1], y: [6, 0], x: [-3, 0] },
      { duration: 0.28, ease: 'easeOut' },
    )
    return () => motion.stop()
  }, [signature, reduced])
  if (!latest) return null
  const count = steps.length
  const live = active || latest.state === 'running'
  const symbol = live ? (
    <WorkBot
      mode={
        /^Reading /.test(latest.label)
          ? 'reading'
          : /^Running .*test/i.test(latest.label)
            ? 'testing'
            : 'working'
      }
    />
  ) : latest.state === 'failed' ? (
    <CircleAlert className="text-amber-300" size={14} />
  ) : latest.state === 'passed' ? (
    <Check size={14} className="text-emerald-400" />
  ) : (
    <ListTree size={14} />
  )
  if (count === 1 && !inspect)
    return (
      <div className="flex min-w-0 items-center gap-1.5 py-0.5 text-xs text-muted-foreground">
        {symbol}
        <span ref={label} className="truncate" title={latest.label}>
          {latest.label}
        </span>
      </div>
    )
  return (
    <Collapsible className="my-0.5 min-w-0 text-xs text-muted-foreground">
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          className="group -ml-1.5 max-w-full font-normal"
          title={latest.label}
        >
          {symbol}
          <span ref={label} className="truncate">
            {latest.label}
          </span>
          {count > 1 && <span className="shrink-0 tabular-nums">· {count} steps</span>}
          <ChevronRight className="group-data-[state=open]:rotate-90 motion-safe:transition-transform" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="max-h-52 overflow-auto py-1" aria-label="Activity, latest first">
          {steps
            .slice()
            .reverse()
            .map(({ label, state, at }, i) => {
              const Icon = state === 'failed' ? CircleAlert : state === 'passed' ? Check : Terminal
              return (
                <li key={count - i} className="flex items-start gap-2 py-1">
                  <Icon
                    aria-hidden
                    size={13}
                    className={
                      'mt-0.5 shrink-0 ' +
                      (state === 'failed'
                        ? 'text-amber-300'
                        : state === 'passed'
                          ? 'text-emerald-400'
                          : '')
                    }
                  />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{label}</span>
                  {at !== undefined && <MessageTime timestamp={new Date(at)} />}
                </li>
              )
            })}
        </ol>
        {inspect && (
          <Button size="xs" variant="ghost" onClick={inspect}>
            Open transcript
          </Button>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
