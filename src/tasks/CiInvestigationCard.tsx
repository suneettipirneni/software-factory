import { useRef } from 'react'
import {
  ChevronRight,
  CircleCheck,
  Clock3,
  Copy,
  ExternalLink,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  Workflow,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Spinner } from '@/components/ui/spinner'
import type { CiInvestigation } from '../../shared/ciInvestigation'
import { failed, runSource } from '../../shared/github'
import { copy } from '../transcript/copy'
import './ciInvestigationCard.css'

type Props = {
  pin: CiInvestigation
  phase: 'draft' | 'checking' | 'edited' | 'queued' | 'launched' | 'uncertain' | 'resolving'
  restore?: () => void
}

const phases = {
  draft: { icon: ShieldCheck, label: 'GitHub will be rechecked at launch.' },
  queued: { icon: Clock3, label: 'Queued · GitHub will be rechecked at launch.' },
  checking: { icon: Spinner, label: 'Checking GitHub…' },
  uncertain: { icon: TriangleAlert, label: 'Waiting for launch confirmation.' },
  resolving: { icon: Spinner, label: 'Confirming the original request…' },
  edited: { icon: TriangleAlert, label: 'CI metadata edited. Launch blocked.' },
  launched: { icon: CircleCheck, label: 'Checked at launch' },
} satisfies Record<Props['phase'], { icon: typeof ShieldCheck | typeof Spinner; label: string }>

function Jobs({ jobs }: { jobs: CiInvestigation['topic']['jobs'] }) {
  return (
    <ul className="ci-pin-jobs" aria-label="Selected CI jobs" tabIndex={0}>
      {jobs.map((job) => (
        <li key={job.id}>
          <div className="ci-pin-job">
            <bdi>{job.name}</bdi>
            <code data-failed={failed(job.conclusion)}>{job.conclusion}</code>
          </div>
          {job.steps.length ? (
            <ol aria-label={'Failed steps for ' + job.name}>
              {job.steps.map((step) => (
                <li key={step.number}>
                  <code>#{step.number}</code>
                  <bdi>{step.name}</bdi>
                  <code
                    className={step.conclusion === job.conclusion ? 'sr-only' : undefined}
                    data-failed="true"
                  >
                    {step.conclusion}
                  </code>
                </li>
              ))}
            </ol>
          ) : (
            <p>No failed step reported.</p>
          )}
          {job.omitted > 0 && (
            <p>
              {job.omitted} {job.omitted === 1 ? 'step' : 'steps'} omitted.
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

export function CiInvestigationCard({ pin, phase, restore }: Props) {
  const { topic, order, partial } = pin
  const { icon: Icon, label } = phases[phase]
  const trigger = useRef<HTMLButtonElement>(null)
  const attempt = runSource(topic) + '/attempts/' + topic.attempt
  // The shared snapshot sorts by job ID. Mirror the operator's selection order here.
  const jobs = topic.jobs.toSorted((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  const names = jobs.map((job) => job.name).join(', ')
  return (
    <Card
      className="ci-pin"
      size="sm"
      role="group"
      aria-label="CI investigation"
      data-phase={phase}
    >
      <div className="ci-pin-origin">
        <span>
          <Workflow aria-hidden />
          <bdi>{topic.repo}</bdi>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          title={'Copy full commit ' + topic.head}
          aria-label={'Head ' + topic.head.slice(0, 8) + ' · Copy full commit ' + topic.head}
          onClick={() => copy(topic.head)}
        >
          <code>Head {topic.head.slice(0, 8)}</code>
          <Copy aria-hidden />
        </Button>
        <Button asChild variant="link" size="xs">
          <a
            href={attempt}
            title={'Open ' + topic.name + ' on GitHub'}
            target="_blank"
            rel="noreferrer"
          >
            <span>
              Run #{topic.run} · attempt {topic.attempt}
            </span>
            <ExternalLink aria-hidden />
          </a>
        </Button>
      </div>
      <Collapsible key={attempt + '/' + topic.head + '/' + order.join(',')}>
        <CollapsibleTrigger asChild>
          <Button
            className="ci-pin-toggle"
            ref={trigger}
            variant="ghost"
            type="button"
            size="xs"
            title={names}
          >
            <ChevronRight aria-hidden />
            <span>
              {jobs.length} selected {jobs.length === 1 ? 'job' : 'jobs'}
            </span>
            <bdi>{names}</bdi>
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <Jobs jobs={jobs} />
        </CollapsibleContent>
      </Collapsible>
      <div className="ci-pin-status">
        <span role="status" aria-atomic="true">
          <Icon aria-hidden />
          {label}
        </span>
        {partial && <span className="ci-pin-partial">Partial job list</span>}
        {phase === 'edited' && restore && (
          <Button
            variant="outline"
            type="button"
            size="xs"
            onClick={() => {
              trigger.current?.focus({ preventScroll: true })
              restore()
            }}
          >
            <RotateCcw aria-hidden />
            Restore CI metadata
          </Button>
        )}
      </div>
    </Card>
  )
}
