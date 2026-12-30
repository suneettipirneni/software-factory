import { ChevronRight, ListChecks, Terminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { Step } from '../../shared/loops'
import { parseIntent, observation } from '../../shared/intent'

// Only inline code is supported here. Reports cannot embed links or remote media.
function PlanText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`\n]+`)/).map((part, i) =>
        i % 2 ? (
          <code key={i} className="rounded bg-muted px-1 font-mono text-[0.92em] text-foreground">
            {part.slice(1, -1)}
          </code>
        ) : (
          part
        ),
      )}
    </>
  )
}

export function IntentReview({
  plan,
  lead,
}: {
  lead?: Step
  plan: Extract<ReturnType<typeof parseIntent>, { phase: 'ready' }>
}) {
  const match = lead?.baseline?.phase === 'matched' ? lead.baseline : undefined
  const command = match && lead?.commands[match.command - 1]
  const quote = command && match ? observation(plan.baseline) : undefined
  return (
    <section
      aria-label="Proposed delivery plan"
      className="grid gap-0.5 text-[13px] leading-5 wrap-anywhere"
    >
      <p className="whitespace-pre-wrap font-medium">
        <PlanText text={plan.intent} />
      </p>
      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button type="button" size="xs" variant="ghost" className="px-0">
            <ChevronRight />
            Plan and proof{' '}
            <span className="font-normal text-muted-foreground">
              {plan.tasks.length} {plan.tasks.length === 1 ? 'step' : 'steps'}
            </span>
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="grid gap-1">
          <ol className="grid gap-1 border-l border-border pl-3">
            {plan.tasks.map((task, i) => (
              <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
                <span className="font-mono text-xs leading-5 whitespace-nowrap text-muted-foreground">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span>
                  <PlanText text={task} />
                </span>
              </li>
            ))}
          </ol>
          <div className="flex gap-2 text-muted-foreground">
            <ListChecks className="mt-0.5 size-4 shrink-0" />
            <p className="whitespace-pre-wrap">
              <PlanText text={plan.proof} />
            </p>
          </div>

          <dl className="grid gap-0.5 pt-1">
            <dt className="font-medium">Current behavior</dt>
            <dd className="whitespace-pre-wrap text-muted-foreground">
              <PlanText text={quote?.description ?? plan.baseline} />
              {quote && match && command && (
                <div
                  className="my-1.5 grid gap-1 rounded-md border bg-muted/30 px-2 py-1.5"
                  role="group"
                  aria-label="Observed command output"
                >
                  <div className="flex items-center gap-1.5 text-xs">
                    <Terminal className="size-3.5 shrink-0" />
                    <code className="min-w-0 truncate" title={command}>
                      {command}
                    </code>
                    <span className="ml-auto shrink-0">Exit {match.exit}</span>
                  </div>
                  <code className="text-xs leading-5 text-foreground">{quote.excerpt}</code>
                </div>
              )}
            </dd>
            <dt className="font-medium">Risk and guard</dt>
            <dd className="whitespace-pre-wrap text-muted-foreground">
              <PlanText text={plan.risk} />
            </dd>
          </dl>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
