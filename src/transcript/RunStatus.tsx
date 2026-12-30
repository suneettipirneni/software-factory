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
    if (phase === 'review' && pendingVerification(task))
      return (
        <div className="activity">
          <CircleAlert className="text-amber-300" />
          Verification needed
        </div>
      )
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
    const [title, Icon] = states[phase]
    return (
      <div className="activity">
        <Icon className={Icon === CircleAlert ? 'text-red-300' : undefined} />
        {title}
      </div>
    )
  }
  const { label, note, elapsed, age } = currentWork(task)
  const entries = task.entries.slice(task.base || 0)
  const commands = entries.filter((e) => e.kind === 'tool')
  const last = commands.at(-1)
  const tests = commands.filter((e) => isTestCommand(e.text))
  const files = [...new Set(entries.filter((e) => e.kind === 'diff').map((e) => e.text))]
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
  return (
    <Trace className="activity run-info">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status="running">
            <TraceIcon>
              <Stage />
            </TraceIcon>
            <TraceTitle>
              {activeStep?.step || (task.stage === 'Review' ? 'Watching' : task.stage)}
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
