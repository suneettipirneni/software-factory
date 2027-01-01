import { runSummary, writtenFiles } from '../tasks/runSummary'
import { pendingVerification } from './delivery'
import {
  CircleAlert,
  CircleCheck,
  Clock3,
  FileDiff,
  FlaskConical,
  Layers,
  Terminal,
  Radio,
  CodeXml,
  Hourglass,
  MessageSquareText,
} from 'lucide-react'
import {
  Trace,
  TraceLine,
  TraceTitle,
  TraceDescription,
  TraceIcon,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
} from '@/components/ui/trace'
import {
  currentWork,
  clock,
  commandLabel,
  runPhase,
  commandPhase,
  isTestCommand,
} from '../tasks/activity'
import type { Task } from '../tasks/types'

export function RunStatus({ task }: { task: Task }) {
  const phase = runPhase(task)
  if (phase !== 'live') {
    const gap = phase === 'review' && pendingVerification(task)
    const states = {
      completed: ['Completed', CircleCheck],
      queued: ['Queued', Clock3],
      paused: ['Paused', Clock3],
      imported: ['Imported transcript', MessageSquareText],
      review: ['Ready for review', FileDiff],
      failed: ['Run failed', CircleAlert],
      stopped: ['Run stopped', CircleAlert],
      interrupted: ['Run interrupted', CircleAlert],
    } as const
    const review = task.entries.at(-1)?.sessionReview
    const [title, Icon] =
      review === 'stalled'
        ? (['Review stalled', CircleAlert] as const)
        : review === 'blocked' && !gap
          ? (['Review blocked', CircleAlert] as const)
          : gap
            ? (['Verification needed', CircleAlert] as const)
            : states[phase]
    if (task.source === 'Codex' && (phase === 'review' || phase === 'completed')) {
      const { plan, completed, checks, files } = runSummary(task)
      if (plan.length || files.length || checks)
        return (
          <Trace className="activity run-info">
            <TraceCollapsible key="finished">
              <TraceCollapsibleTrigger>
                <TraceLine>
                  <TraceIcon>
                    <Icon className={gap ? 'text-amber-300' : undefined} />
                  </TraceIcon>
                  <TraceTitle>{title}</TraceTitle>
                  <TraceDescription>
                    {[
                      files.length ? files.length + (files.length === 1 ? ' file' : ' files') : '',
                      plan.length ? completed + '/' + plan.length + ' steps' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </TraceDescription>
                </TraceLine>
              </TraceCollapsibleTrigger>
              <TraceCollapsibleContent>
                <Trace>
                  {plan.map((p, i) => (
                    <TraceLine key={i}>
                      <TraceIcon>
                        {p.status === 'completed' ? (
                          <CircleCheck />
                        ) : (
                          <CircleAlert className="text-amber-300" />
                        )}
                      </TraceIcon>
                      <TraceTitle className="whitespace-normal break-words">{p.step}</TraceTitle>
                    </TraceLine>
                  ))}
                  {!!files.length && (
                    <TraceLine>
                      <TraceIcon>
                        <FileDiff />
                      </TraceIcon>
                      <TraceTitle className="whitespace-normal break-all">
                        {files.join(', ')}
                      </TraceTitle>
                    </TraceLine>
                  )}
                  {checks && (
                    <TraceLine>
                      <TraceIcon>
                        <FlaskConical />
                      </TraceIcon>
                      <TraceTitle>Last test run · {checks}</TraceTitle>
                    </TraceLine>
                  )}
                </Trace>
              </TraceCollapsibleContent>
            </TraceCollapsible>
          </Trace>
        )
    }
    return (
      <div className="activity">
        <Icon
          className={gap ? 'text-amber-300' : Icon === CircleAlert ? 'text-red-300' : undefined}
        />
        {title}
      </div>
    )
  }
  const activity = currentWork(task)
  const { label, note, elapsed, age } = activity
  const entries = task.entries.slice(task.base || 0)
  const reviewing = entries.findLast((e) => e.sessionReview)?.sessionReview
  const progress =
    reviewing === 'reviewing'
      ? 'Independent review'
      : reviewing === 'correcting'
        ? 'Correcting findings'
        : undefined
  const commands = entries.filter((e) => e.kind === 'tool')
  const last = commands.at(-1)
  const tests = commands.filter((e) => isTestCommand(e.text))
  const files = writtenFiles(entries)
  const lastPhase = last && commandPhase(last)
  const active = lastPhase === 'running'
  const failed = commands.filter((e) => commandPhase(e) === 'failed')
  const demo = task.source === 'Demo' || task.source === 'Local'
  const Stage =
    task.stage === 'Testing' ? FlaskConical : task.stage === 'Building' ? CodeXml : Layers
  const plan = task.plan ?? []
  const activeStep = plan.find((step) => step.status === 'inProgress')
  const completedSteps = plan.filter((step) => step.status === 'completed').length
  const waiting = age != null && age >= 5
  if (activity.phase === 'starting')
    return (
      <Trace className="activity run-info">
        <TraceLine status="running">
          <TraceIcon>
            <Hourglass />
          </TraceIcon>
          <TraceTitle>{label}</TraceTitle>
          <TraceDescription>{elapsed}</TraceDescription>
        </TraceLine>
      </Trace>
    )
  return (
    <Trace className="activity run-info">
      <TraceCollapsible key="running" defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status="running">
            <TraceIcon>
              <Stage />
            </TraceIcon>
            <TraceTitle>
              {progress || activeStep?.step || (task.stage === 'Review' ? 'Watching' : task.stage)}
            </TraceTitle>
            <TraceDescription>
              {plan.length
                ? completedSteps + '/' + plan.length + ' steps'
                : task.profile || task.agent}{' '}
              · {elapsed || clock(task.seconds)}
            </TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {(!last || demo || task.source === 'Transcript' || label === 'Writing reply') && (
              <TraceLine>
                <TraceIcon>{demo ? <Clock3 /> : <Radio />}</TraceIcon>
                <TraceTitle>{label}</TraceTitle>
              </TraceLine>
            )}
            {last && (
              <TraceLine status={lastPhase === 'failed' ? 'error' : active ? 'running' : undefined}>
                <TraceIcon>
                  <Terminal />
                </TraceIcon>
                <TraceTitle title={last.text}>
                  {active
                    ? 'Running'
                    : demo
                      ? 'Sample command'
                      : lastPhase === 'failed'
                        ? 'Failed'
                        : 'Last command'}{' '}
                  · {commandLabel(last.text)}
                </TraceTitle>
              </TraceLine>
            )}
            {note && !(entries.at(-1)?.kind === 'assistant' && entries.at(-1)?.text === note) && (
              <div className="trace-note">
                <MessageSquareText />
                <span title={note}>{note}</span>
              </div>
            )}
            <TraceLine>
              <TraceIcon>
                <FileDiff />
              </TraceIcon>
              <TraceTitle>
                {files.length} {files.length === 1 ? 'file' : 'files'} · {commands.length}{' '}
                {commands.length === 1 ? 'tool' : 'tools'} · {tests.length}{' '}
                {tests.length === 1 ? 'test command' : 'test commands'}
                {failed.length
                  ? ' · ' +
                    failed.length +
                    (failed.length === 1 ? ' tool failure' : ' tool failures')
                  : ''}
              </TraceTitle>
            </TraceLine>
            {task.plan?.map((p, i) => (
              <TraceLine key={i} status={p.status === 'inProgress' ? 'running' : undefined}>
                <TraceIcon>{p.status === 'completed' ? <CircleCheck /> : <Layers />}</TraceIcon>
                <TraceTitle title={p.step}>{p.step}</TraceTitle>
              </TraceLine>
            ))}
            {waiting && (
              <TraceLine>
                <TraceIcon>
                  <Hourglass />
                </TraceIcon>
                <TraceTitle>Last update {clock(age)} ago</TraceTitle>
              </TraceLine>
            )}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
