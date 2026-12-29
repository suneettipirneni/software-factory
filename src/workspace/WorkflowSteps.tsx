import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { failed, type WorkflowJob, type WorkflowStep } from '../../shared/github'

export function WorkflowSteps({ job, source }: { job: WorkflowJob; source: string }) {
  const failures = job.steps.filter((s) => failed(s.conclusion))
  const others = job.steps.filter((s) => !failed(s.conclusion))
  function step(s: WorkflowStep) {
    return (
      <a
        key={s.number}
        data-failed={failed(s.conclusion)}
        href={source + '#step:' + s.number + ':1'}
        target="_blank"
        rel="noreferrer"
      >
        <code>{s.number}</code>
        <bdi>{s.name}</bdi>
        <small>{s.conclusion || s.status}</small>
        <ArrowUpRight size={12} aria-hidden />
      </a>
    )
  }
  return (
    <CollapsibleContent>
      {!job.steps.length && <small>No step metadata reported.</small>}
      {failures.map(step)}
      {failures.length > 0 && others.length > 0 ? (
        <Collapsible className="gh-other-steps">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="xs">
              <ChevronRight aria-hidden />
              {others.length} other {others.length === 1 ? 'step' : 'steps'}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>{others.map(step)}</CollapsibleContent>
        </Collapsible>
      ) : (
        others.map(step)
      )}
      {job.stepCount > job.steps.length && (
        <small>
          Showing {job.steps.length} of {job.stepCount} steps, prioritizing failures. Open the job
          for all steps.
        </small>
      )}
    </CollapsibleContent>
  )
}
