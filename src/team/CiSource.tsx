import { ArrowUpRight, ChevronRight, Copy, ExternalLink, GitBranch, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { CiTopic } from '../../shared/ciTopic'
import { failed, runSource } from '../../shared/github'
import { copy } from '../transcript/copy'
import { ciBody } from './ciDiscussion'
import './ciSource.css'

type Props = {
  topic: CiTopic
  body: string
  inspect: (topic: CiTopic) => void
}

function Job({
  job,
  source,
  expanded,
}: {
  job: CiTopic['jobs'][number]
  source: string
  expanded: boolean
}) {
  return (
    <Collapsible className="ci-source-job" defaultOpen={expanded}>
      <div className="ci-source-row">
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" size="xs" className="ci-source-toggle">
            <ChevronRight aria-hidden />
            <span className="ci-source-summary">
              <bdi>{job.name}</bdi>
              <code data-failed={failed(job.conclusion)}>{job.conclusion}</code>
            </span>
          </Button>
        </CollapsibleTrigger>
        <Button asChild variant="ghost" size="icon-xs">
          <a
            aria-label={'Open job ' + job.name + ' on GitHub'}
            title="Open job on GitHub"
            href={source + '/job/' + job.id}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink aria-hidden />
          </a>
        </Button>
      </div>
      <CollapsibleContent>
        <div className="ci-source-steps">
          {job.steps.length ? (
            <ol aria-label={'Failed steps for ' + job.name}>
              {job.steps.map((step) => (
                <li key={step.number}>
                  <code>#{step.number}</code>
                  <bdi>{step.name}</bdi>
                  <code
                    data-failed={failed(step.conclusion)}
                    data-repeated={step.conclusion === job.conclusion}
                  >
                    {step.conclusion}
                  </code>
                </li>
              ))}
            </ol>
          ) : (
            <p>No failed steps recorded in this snapshot.</p>
          )}
          {job.omitted > 0 && (
            <p>
              {job.omitted} {job.omitted === 1 ? 'step' : 'steps'} omitted. Open the job for
              details.
            </p>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function CiSource({ topic, body, inspect }: Props) {
  // Strip the generated suffix only. Notes and workflow metadata remain plain text.
  const suffix = ciBody(topic, '')
  const note =
    body === suffix ? '' : body.endsWith('\n\n' + suffix) ? body.slice(0, -suffix.length - 2) : body
  const source = runSource(topic)
  const attempt = source + '/attempts/' + topic.attempt
  return (
    <>
      {note && (
        <div className="ci-source-note">
          <bdi>{note}</bdi>
        </div>
      )}
      <section
        className="ci-source"
        aria-label={
          'CI snapshot for ' + topic.repo + ' run ' + topic.run + ' attempt ' + topic.attempt
        }
      >
        <div className="ci-source-context">
          <div className="ci-source-run">
            <span>
              <Workflow aria-hidden />
              <bdi>{topic.repo}</bdi>
            </span>
            <Button asChild variant="link" size="xs">
              <a
                href={attempt}
                target="_blank"
                rel="noreferrer"
                title="Open this attempt on GitHub"
              >
                <span>
                  Run #{topic.run} · attempt {topic.attempt}
                </span>
                <ExternalLink aria-hidden />
              </a>
            </Button>
          </div>
          <h3>
            <bdi>{topic.name}</bdi>
          </h3>
          <div className="ci-source-ref">
            {topic.headBranch && (
              <span>
                <GitBranch aria-hidden />
                <bdi dir="ltr">{topic.headBranch}</bdi>
              </span>
            )}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-label={'Head ' + topic.head.slice(0, 8) + ' · Copy full commit ' + topic.head}
              title={'Copy full commit ' + topic.head}
              onClick={() => copy(topic.head)}
            >
              <code>Head {topic.head.slice(0, 8)}</code>
              <Copy aria-hidden />
            </Button>
          </div>
        </div>
        <div className="ci-source-jobs">
          {topic.jobs.map((job, index) => (
            <Job
              key={attempt + '/' + topic.head + '/' + job.id}
              job={job}
              source={source}
              expanded={index === 0}
            />
          ))}
        </div>
        <div className="ci-source-actions">
          <span>
            Snapshot · {topic.jobs.length} {topic.jobs.length === 1 ? 'job' : 'jobs'}
          </span>
          <Button type="button" variant="outline" size="xs" onClick={() => inspect(topic)}>
            View latest run <ArrowUpRight aria-hidden />
          </Button>
        </div>
      </section>
    </>
  )
}
